// Agenda and table screens. This used to live in the browser bundle; it moved here so
// nothing of it reaches the browser before its reveal date (config/reveals.ts).
// Everything marked `sample` is placeholder until the organisers send the real content.

export type AgendaContent = {
  sample: boolean;
  program: { time: string; title: string }[];
  games: { icon: string; title: string; text: string }[];
};

export const SAMPLE_AGENDA: AgendaContent = {
  sample: true,
  program: [
    { time: '18:00', title: 'Зочдыг угтах' },
    { time: '18:30', title: 'TechPack-ийн 5 жилийн ойн нээлт' },
    { time: '19:00', title: 'Таван жилийн онцлох мөчүүд' },
    { time: '19:30', title: 'Ширээ хоорондын тоглоом' },
    { time: '20:30', title: 'Шагнал гардуулах' },
    { time: '21:00', title: 'Шинэ жилийн баярын хөтөлбөр' },
  ],
  games: [
    {
      icon: 'snow',
      title: 'Цасан бөмбөг',
      text: 'Ширээгээрээ өрсөлдөх хурдны тоглоом · 19:30',
    },
    {
      icon: 'cup',
      title: 'Шинэ жилийн квиз',
      text: 'TechPack-ийн 5 жилийн түүх, 20 асуулт',
    },
    { icon: 'gift', title: 'Нууц Санта', text: 'Бэлгээ солилцох · 20:00' },
  ],
};
