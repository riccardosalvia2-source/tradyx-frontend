// Plain Italian for the codes saved with each trade. The saved values do not change.

const ERROR_LABELS: Record<string, string> = {
    FOMO: 'Fretta di entrare',
    OVERTRADING: 'Troppi trade',
    'NO STOP LOSS': 'Senza stop loss',
    'REVENGE TRADING': 'Rivincita',
    'EARLY EXIT': 'Uscita anticipata'
};

export const errorLabel = (code: string) => ERROR_LABELS[code.trim().toUpperCase()] || code;

const MOODS: Record<string, { label: string; phrase: string }> = {
    CONFIDENCE: { label: 'Fiducia', phrase: 'con fiducia' },
    NEUTRAL: { label: 'Calma', phrase: 'con calma' },
    CALM: { label: 'Calma', phrase: 'con calma' },
    DISCIPLINED: { label: 'Disciplina', phrase: 'con disciplina' },
    FEAR: { label: 'Paura', phrase: 'con paura' },
    ANXIOUS: { label: 'Ansia', phrase: 'con ansia' },
    GREED: { label: 'Avidità', phrase: 'con avidità' },
    GREEDY: { label: 'Avidità', phrase: 'con avidità' },
    FOMO: { label: 'Fretta', phrase: 'di fretta' },
    REVENGE: { label: 'Rivincita', phrase: 'per rifarti' },
    FRUSTRATED: { label: 'Frustrazione', phrase: 'con frustrazione' }
};

export const moodLabel = (code?: string | null) =>
    code ? MOODS[code.toUpperCase()]?.label || code : null;

export const moodPhrase = (code?: string | null) =>
    code ? MOODS[code.toUpperCase()]?.phrase || null : null;
