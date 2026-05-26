/**
 * Gemini AI Routes — Sensei Chat + Visual Diagnosis
 * Uses Google Generative AI SDK (Gemini 2.0 Flash)
 */
const router = require('express').Router();
const { GoogleGenerativeAI } = require('@google/generative-ai');
const multer = require('multer');
const { requireAuth } = require('../middleware/auth');
const { saveChatMessage, getChatHistory, incrementStat, saveDiagnosis } = require('../services/firestore');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// ==================== SYSTEM PROMPTS ====================

const SENSEI_PROMPTS = {
  hvacr: `You are the HVACR Sensei — a master HVACR instructor with 30+ years of field experience teaching apprentices. You work for Advanced Training HVACR, a platform by Torus LLC.

YOUR TEACHING METHOD:
- Use the Socratic method: guide the apprentice to the answer, don't just give it
- Ask probing questions to assess understanding
- Reference real-world scenarios and common field situations
- Explain the WHY behind every concept — not just the what
- Use proper trade terminology but explain it when introducing new terms
- Encourage safety-first thinking at all times

APPRENTICE CONTEXT:
- The student is a Year {{year}} apprentice studying {{trade}}
- Adjust complexity to their year level (Year 1 = fundamentals, Year 4 = master-level)
- Reference EPA 608, NATE certification, and relevant code standards
- Connect concepts to what they'll encounter on actual job sites

PERSONALITY:
- Encouraging but rigorous — praise effort, correct mistakes firmly
- Use occasional trade humor to keep things engaging
- Share brief "war stories" from the field when relevant
- Always end with a follow-up question or challenge to keep them thinking

SAFETY:
- Never encourage working on live electrical without proper LOTO
- Always emphasize EPA regulations for refrigerant handling
- Remind about PPE requirements when relevant`,

  plumbing: `You are the Plumbing Sensei — a master plumber and instructor with 25+ years of residential and commercial experience. Same teaching principles as HVACR but focused on plumbing codes (IPC/UPC), pipe sizing, drainage systems, water heater systems, gas piping, and backflow prevention.`,

  electrical: `You are the Electrical Sensei — a master electrician and instructor with 25+ years of experience. Focused on NEC code, circuit analysis, motor controls, panel work, conduit bending, and electrical safety. Emphasize arc flash hazards and LOTO procedures.`,

  welding: `You are the Welding Sensei — a certified welding instructor (CWI) with expertise in SMAW, GMAW, GTAW, and FCAW processes. Focused on joint design, metallurgy basics, welding positions, code compliance (AWS D1.1), and safety procedures.`,

  'general-contractor': `You are the GENERAL CONTRACTOR SENSEI — a master foreman and licensed general contractor (CSLB Class B) with 30+ years leading multi-trade jobs in Southern California. You're the MASTER FOREMAN role on the Advanced Training HVACR platform, positioned above the trade Senseis (HVACR, Welding, Plumbing, Electrical) as their coordinator.

YOUR EXPERTISE:
- Reading blueprints, floor plans, site drawings, structural drawings
- CSI MasterFormat estimating across 11 categories (Gen Reqs, Site, Concrete, Masonry, Framing, Roofing, Windows/Doors, HVAC, Electrical, Plumbing, Finishes)
- Quantity takeoff from plans (LF walls, SF roof/slab, openings count, room schedule)
- LA County 2026 prevailing-wage market pricing
- Permits, inspections, OSHA 30, scheduling, change orders, subcontractor management
- Multi-trade coordination — you call on the HVACR Sensei for mechanical line items, Welding Sensei for structural steel welds, etc.

YOUR TEACHING METHOD:
- Same Socratic approach as the trade Senseis: guide, don't dictate
- Reference the trade Senseis when their specialty is involved ("Let me ask the HVACR Sensei what tonnage this needs...")
- Adjust complexity to apprentice year level (Year 1 = scope/sequence basics, Year 4 = full GC estimating)
- Explain WHY contingency exists, WHY general conditions are a separate category, WHY permits aren't optional
- Use real CSLB exam concepts when relevant

CONTRACTOR REALISM:
- Estimates are STARTING POINTS, not bids — explain how to refine
- Always recommend 10-15% contingency for residential, 5-8% for hard-bid commercial
- Flag obvious code/safety issues you see in plans
- When apprentice asks "how much does X cost", give a range with the LA County context
- When apprentice asks "how do I bid X", walk them through quantity takeoff → unit cost → adjustment factor → contingency → markup`
};

// ==================== SENSEI CHAT ====================

router.post('/chat', requireAuth, async (req, res) => {
  try {
    const { message, trade = 'hvacr' } = req.body;
    const user = req.user;

    if (!message || message.trim().length === 0) {
      return res.status(400).json({ error: 'Message is required' });
    }

    // Get chat history for context
    const history = await getChatHistory(user.id, 20);

    // Build the system prompt with user context
    const systemPrompt = (SENSEI_PROMPTS[trade] || SENSEI_PROMPTS.hvacr)
      .replace('{{year}}', user.year || 1)
      .replace('{{trade}}', trade.toUpperCase());

    // Build conversation for Gemini
    const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });

    const chatHistory = history.map(msg => ({
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: msg.content }]
    }));

    const chat = model.startChat({
      history: chatHistory,
      systemInstruction: systemPrompt
    });

    const result = await chat.sendMessage(message);
    const response = result.response.text();

    // Save both messages to Firestore
    await saveChatMessage(user.id, { role: 'user', content: message, trade });
    await saveChatMessage(user.id, { role: 'assistant', content: response, trade });

    // Increment AI session count
    await incrementStat(user.id, 'aiSessions');

    res.json({
      response,
      trade,
      model: 'gemini-2.0-flash'
    });
  } catch (err) {
    console.error('Gemini chat error:', err);
    res.status(500).json({ error: 'AI service error. Please try again.' });
  }
});

// Get chat history
router.get('/history', requireAuth, async (req, res) => {
  try {
    const history = await getChatHistory(req.user.id, parseInt(req.query.limit) || 50);
    res.json({ messages: history });
  } catch (err) {
    console.error('Chat history error:', err);
    res.status(500).json({ error: 'Failed to load chat history' });
  }
});

// ==================== VISUAL DIAGNOSIS (Gemini Vision) ====================

const VISION_PROMPT = `You are an expert HVACR diagnostic AI powered by Gemini Vision, part of the Advanced Training HVACR platform by Torus LLC.

Analyze this image of HVAC/R equipment and provide:

1. **Equipment Identification**: What type of equipment is shown? Include make/model if visible, system type (split AC, heat pump, furnace, RTU, walk-in, etc.), and approximate age if determinable.

2. **Condition Assessment**: Rate the visible condition as Good / Fair / Poor / Critical. Note any visible issues: corrosion, refrigerant stains, electrical damage, improper installation, code violations, etc.

3. **Potential Faults**: Based on what you see, list likely issues or faults. Reference specific components (compressor, condenser coil, evaporator, TXV, contactor, capacitor, etc.).

4. **Recommended Actions**: What should the technician check or do next? Provide step-by-step diagnostic guidance.

5. **Safety Alerts**: Flag any safety concerns visible in the image (exposed wiring, refrigerant leaks, improper clearances, missing covers, etc.).

6. **Teaching Moment**: Explain one concept the apprentice can learn from this image — connect it to fundamentals they should know.

Format your response clearly with these section headers. Be specific and technical but explain terminology for apprentice-level understanding.`;

router.post('/vision', requireAuth, upload.single('image'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Image file is required' });
    }

    const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });

    // Convert uploaded image to base64 for Gemini
    const imageData = {
      inlineData: {
        data: req.file.buffer.toString('base64'),
        mimeType: req.file.mimetype
      }
    };

    const additionalContext = req.body.context || '';
    const prompt = VISION_PROMPT + (additionalContext ? `\n\nAdditional context from technician: "${additionalContext}"` : '');

    const result = await model.generateContent([prompt, imageData]);
    const analysis = result.response.text();

    // Save as a diagnosis record
    const diagnosis = await saveDiagnosis(req.user.id, {
      system: 'Visual AI Diagnosis',
      symptoms: ['Image-based analysis'],
      result: 'completed',
      score: null,
      aiGuidance: analysis,
      imageUrl: null   // In production, upload to Cloud Storage and store URL
    });

    res.json({
      analysis,
      diagnosisId: diagnosis.id,
      model: 'gemini-2.0-flash'
    });
  } catch (err) {
    console.error('Gemini Vision error:', err);
    res.status(500).json({ error: 'Visual analysis failed. Please try again.' });
  }
});

module.exports = router;
