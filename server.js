const express = require('express');
const cors = require('cors');
const Anthropic = require('@anthropic-ai/sdk');

const app = express();
const PORT = process.env.PORT || 3000;

// Klucz API z zmiennej środowiskowej Render.com
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

app.use(cors({
  origin: [
    'https://verdant-brigadeiros-983ef4.netlify.app',
    'http://localhost:8080',
    'http://127.0.0.1:8080'
  ]
}));
app.use(express.json());

// Health check
app.get('/', (req, res) => {
  res.json({ status: 'RIG Backend działa ✅' });
});

// AI Feedback endpoint
app.post('/feedback', async (req, res) => {
  const { run, mode } = req.body;

  if (!run || !run.paceSecPerKm) {
    return res.status(400).json({ error: 'Brak danych treningu' });
  }

  // Adaptywny ton na podstawie tempa
  let toneInstruction;
  if (run.paceSecPerKm > 480) {
    toneInstruction = `Jesteś brutalnie szczerym trenerem w stylu drill sergeant. Wynik jest słaby — mów to bez ogródek, z ostrym sarkazmem i humorem. Porównuj do żółwi, ślimaków, emerytów na zakupach. Atakuj wynik, nie osobę. Zakończ JEDNĄ konkretną radą co poprawić.`;
  } else if (run.paceSecPerKm > 360) {
    toneInstruction = `Jesteś szczerym, bezpośrednim trenerem. Wynik jest poniżej średniej — powiedz to wprost ale konstruktywnie. Brak przesłodzeń. Konkretna analiza + co zrobić żeby było lepiej.`;
  } else if (run.paceSecPerKm > 270) {
    toneInstruction = `Jesteś wymagającym trenerem który docenia solidną pracę. Wynik jest przyzwoity — przyznaj to, ale wskaż gdzie jest jeszcze rezerwa do poprawy. Motywuj bez lukrowania.`;
  } else {
    toneInstruction = `Jesteś trenerem który nie rozdaje pochwał za darmo — ale ten wynik na to zasługuje. Doceniaj szczerze, wskaż co działa dobrze, zaproponuj jak utrzymać formę lub gdzie sięgnąć wyżej.`;
  }

  const typeLabel = { easy: 'spokojny bieg', tempo: 'tempo run', interval: 'interwały', long: 'długi bieg', race: 'zawody' };
  const paceMin = Math.floor(run.paceSecPerKm / 60);
  const paceSec = run.paceSecPerKm % 60;
  const paceStr = `${paceMin}:${String(paceSec).padStart(2, '0')}`;

  const userMsg = `Trening biegowy:
- Data: ${run.date || 'brak'}
- Dystans: ${run.dist} km
- Czas: ${Math.floor(run.totalSecs / 60)} min ${run.totalSecs % 60} sek
- Tempo: ${paceStr} min/km
- Tętno: ${run.hr ? run.hr + ' bpm' : 'brak danych'}
- Typ: ${typeLabel[run.type] || run.type}
- Warunki: ${run.notes || 'brak'}
- Notatka osobista: ${run.userNote || 'brak'}
Oceń ten trening.`;

  try {
    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 1000,
      system: toneInstruction + ' Mów po polsku. Maksymalnie 4-5 zdań. Bądź konkretny.',
      messages: [{ role: 'user', content: userMsg }]
    });

    const text = response.content.map(c => c.text || '').join('');
    res.json({ feedback: text });
  } catch (err) {
    console.error('Anthropic error:', err);
    res.status(500).json({ error: 'Błąd AI: ' + err.message });
  }
});

// Chat endpoint
app.post('/chat', async (req, res) => {
  const { messages, paceSecPerKm } = req.body;

  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'Brak historii czatu' });
  }

  const isHarsh = paceSecPerKm > 480;
  const systemPrompt = isHarsh
    ? `Jesteś brutalnie szczerym trenerem biegowym RIG. Odpowiadaj po polsku, bez lukrowania. Max 3 zdania.`
    : `Jesteś trenerem biegowym RIG — szczerym, bezpośrednim, konkretnym. Odpowiadaj po polsku. Max 3 zdania.`;

  try {
    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 500,
      system: systemPrompt,
      messages
    });

    const text = response.content.map(c => c.text || '').join('');
    res.json({ reply: text });
  } catch (err) {
    console.error('Chat error:', err);
    res.status(500).json({ error: 'Błąd AI: ' + err.message });
  }
});

app.listen(PORT, () => {
  console.log(`RIG Backend running on port ${PORT}`);
});
