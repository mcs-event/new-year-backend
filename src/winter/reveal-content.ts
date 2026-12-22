// Agenda and table screens. This used to live in the browser bundle; it moved here so
// nothing of it reaches the browser before its reveal date (config/reveals.ts).
// Everything marked `sample` is placeholder until the organisers send the real content.

export type AgendaContent = {
  sample: boolean;
  program: { time: string; title: string }[];
  games: { icon: string; title: string; text: string }[];
};

// Agenda summary — visible start times (B) and program titles (E).
export const AGENDA: AgendaContent = {
  sample: false,
  program: [
    { time: '17:00', title: 'Welcome' },
    { time: '18:00', title: 'Opening' },
    { time: '18:05', title: 'Mystery artist' },
    { time: '18:20', title: 'Компаниудын Мэндчилгээ' },
    { time: '19:20', title: 'Шагнал гардуулах ёслол' },
    { time: '20:50', title: 'MCS Tech Night Show' },
    { time: '21:50', title: 'Game' },
    { time: '22:05', title: 'Дотоод артист' },
    { time: '22:15', title: 'Colors хамтлаг' },
    { time: '22:30', title: 'Баачка (Niciton)' },
    { time: '22:40', title: "Young Mo'G" },
    { time: '22:55', title: 'Дотоод DJ' },
    { time: '23:25', title: 'Dj Tenuun' },
  ],
  games: [],
};
