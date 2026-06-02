const express = require('express');
const cors = require('cors');
const Anthropic = require('@anthropic-ai/sdk');

const app = express();
const PORT = process.env.PORT || 3000;

// Klucz API z zmiennej środowiskowej Render.com
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

app.use(cors());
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
      model: 'claude-sonnet-4-5',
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
      model: 'claude-sonnet-4-5',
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

// ============ FOOTBALL CAREER SIMULATOR ============

// Player search — uses Claude web search to fetch career data from Transfermarkt
app.post('/player-search', async (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'Brak nazwy zawodnika' });

  try {
    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-5',
      max_tokens: 2000,
      tools: [{ type: 'web_search_20250305', name: 'web_search' }],
      system: `Jesteś asystentem który wyszukuje dane kariery piłkarskiej z Transfermarkt. 
Zawsze odpowiadaj TYLKO w formacie JSON, bez żadnego tekstu przed ani po.
Format odpowiedzi:
{
  "name": "Pełne imię i nazwisko",
  "nationality": "Narodowość",
  "position": "Pozycja",
  "born": "RRRR",
  "career": [
    {
      "season": "2015/16",
      "club": "Nazwa klubu",
      "league": "Nazwa ligi",
      "country": "Kraj",
      "appearances": 25,
      "goals": 5,
      "assists": 3,
      "marketValue": "500 tys. €"
    }
  ]
}
Jeśli nie znajdziesz zawodnika, zwróć: {"error": "Nie znaleziono zawodnika"}`,
      messages: [{ role: 'user', content: `Znajdź dane kariery piłkarskiej zawodnika: ${name}. Wyszukaj na Transfermarkt i zwróć pełną historię klubów sezon po sezonie.` }]
    });

    // Extract text from response (may include tool use blocks)
    const textContent = response.content
      .filter(b => b.type === 'text')
      .map(b => b.text)
      .join('');

    // Try to parse JSON
    const jsonMatch = textContent.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return res.status(404).json({ error: 'Nie znaleziono danych zawodnika' });

    const playerData = JSON.parse(jsonMatch[0]);
    res.json(playerData);
  } catch (err) {
    console.error('Player search error:', err);
    res.status(500).json({ error: 'Błąd wyszukiwania: ' + err.message });
  }
});

// Simulate alternative season
app.post('/simulate-season', async (req, res) => {
  const { player, realCareer, divergeFromSeason, alternativeClub, previousSimulations } = req.body;
  if (!player || !alternativeClub) return res.status(400).json({ error: 'Brak danych' });

  const prevSimsText = previousSimulations && previousSimulations.length > 0
    ? '\n\nPoprzednie symulowane sezony:\n' + previousSimulations.map(s =>
        `${s.season}: ${s.club} — ${s.goals} goli, ${s.assists} asyst, ${s.appearances} meczów. ${s.summary}`
      ).join('\n')
    : '';

  try {
    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-5',
      max_tokens: 1500,
      system: `Jesteś ekspertem od piłki nożnej symulującym alternatywne kariery zawodników. 
Twoje symulacje są realistyczne, uwzględniają poziom ligi, wiek zawodnika, styl gry klubu i historyczne trendy.
Odpowiadaj TYLKO w formacie JSON bez żadnego tekstu przed ani po.`,
      messages: [{
        role: 'user',
        content: `Zasymuluj alternatywny sezon dla zawodnika:

Zawodnik: ${player.name}
Pozycja: ${player.position}
Wiek w tym sezonie: ${player.born ? new Date().getFullYear() - parseInt(player.born) : 'nieznany'}

Rzeczywista kariera do sezonu ${divergeFromSeason}:
${realCareer.map(s => `${s.season}: ${s.club} (${s.league}) — ${s.appearances || '?'} meczów, ${s.goals || 0} goli`).join('\n')}
${prevSimsText}

SCENARIUSZ ALTERNATYWNY: W sezonie ${divergeFromSeason} zawodnik trafia do: ${alternativeClub}

Zasymuluj ten sezon i zwróć JSON:
{
  "season": "${divergeFromSeason}",
  "club": "${alternativeClub}",
  "appearances": <liczba>,
  "goals": <liczba>,
  "assists": <liczba>,
  "marketValueChange": "<np. +2 mln €>",
  "rating": <6.0-9.5>,
  "summary": "<3-4 zdania narracji co się wydarzyło w tym sezonie — transfer, adaptacja, wyniki, kluczowe momenty>",
  "keyMoment": "<jeden kluczowy moment sezonu>",
  "nextSeasonOutlook": "<co może się wydarzyć w następnym sezonie>"
}`
      }]
    });

    const textContent = response.content
      .filter(b => b.type === 'text')
      .map(b => b.text)
      .join('');

    const jsonMatch = textContent.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return res.status(500).json({ error: 'Błąd parsowania odpowiedzi AI' });

    const simulation = JSON.parse(jsonMatch[0]);
    res.json(simulation);
  } catch (err) {
    console.error('Simulation error:', err);
    res.status(500).json({ error: 'Błąd symulacji: ' + err.message });
  }
});

app.listen(PORT, () => {
  console.log(`RIG Backend running on port ${PORT}`);
});
