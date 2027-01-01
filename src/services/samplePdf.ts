import type { AppLanguage } from '../types/pdf';
import { dataUrlToUint8Array, loadPdfLib } from './pdfWriter';

/** Harmless things to fill in: a booking in a library, no papers and no numbers of a person. */
const WORDS = {
  ar: {
    title: 'نموذج تجريبي: حجز قاعة في مكتبة الحي',
    hint: 'اضغط داخل أي خانة واكتب، أو اختر من القائمة. هذا الملف للتجربة فقط.',
    event: 'اسم الفعالية:',
    day: 'اليوم:',
    people: 'عدد الحضور:',
    room: 'القاعة:',
    notes: 'ملاحظات:',
    chairs: 'نحتاج كراسي إضافية',
    rooms: ['قاعة القراءة', 'قاعة الاجتماعات', 'ركن الأطفال', 'الحديقة'],
  },
  en: {
    title: 'Sample form: booking a room in the library',
    hint: 'Tap a field and type, or choose from the list. This file is only for trying things out.',
    event: 'Name of the event:',
    day: 'Day:',
    people: 'How many people:',
    room: 'Room:',
    notes: 'Notes:',
    chairs: 'We need more chairs',
    rooms: ['Reading room', 'Meeting room', 'Children’s corner', 'Garden'],
  },
} as const;

const [WIDTH, HEIGHT] = [595.28, 841.89];
const MARGIN = 36;

/** A form with fields to fill in, in the language of the interface, for who has no file at hand. */
export async function createSamplePdfBytes(lang: AppLanguage): Promise<Uint8Array> {
  const { PDFDocument } = await loadPdfLib();
  const t = WORDS[lang];
  const rtl = lang === 'ar';
  const doc = await PDFDocument.create();
  doc.setTitle(t.title);
  doc.setAuthor('Namat Studio');
  doc.setLanguage(lang);

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(WIDTH * scale);
  canvas.height = Math.floor(HEIGHT * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.textAlign = rtl ? 'right' : 'left';
  const write = (text: string, font: string, y: number, indent = 0) => {
    ctx.font = `${font} "Tajawal", sans-serif`;
    ctx.fillText(text, rtl ? WIDTH - MARGIN - indent : MARGIN + indent, y);
  };

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const band = ctx.createLinearGradient(0, 0, WIDTH, 0);
  band.addColorStop(0, '#1e3a8a');
  band.addColorStop(1, '#2563eb');
  ctx.fillStyle = band;
  ctx.fillRect(0, 0, WIDTH, 95);
  ctx.fillStyle = '#ffffff';
  write(t.title, '800 20px', 48);
  write(t.hint, '600 12px', 74);

  const form = doc.getForm();
  const page = doc.addPage([WIDTH, HEIGHT]);
  /** Fields stand in a column beside their labels: on the left of them in Arabic, on the right in English. */
  const beside = (top: number, width: number, height: number) => ({
    x: rtl ? WIDTH - MARGIN - 130 - width : MARGIN + 130,
    y: HEIGHT - top - height,
    width,
    height,
    borderWidth: 1,
  });
  ctx.fillStyle = '#0f172a';
  const label = (text: string, top: number) => write(text, '700 14px', top + 19);

  const LETTERS = 13;
  const line = (name: string, text: string, top: number, width: number) => {
    label(text, top);
    const field = form.createTextField(name);
    field.addToPage(page, beside(top, width, 28));
    field.setFontSize(LETTERS);
  };

  line('Event', t.event, 133, 370);
  line('Day', t.day, 183, 200);
  line('People', t.people, 233, 200);
  label(t.room, 283);
  const room = form.createDropdown('Room');
  room.addOptions([...t.rooms]);
  room.addToPage(page, beside(283, 200, 28));
  room.setFontSize(LETTERS);
  label(t.notes, 333);
  const notes = form.createTextField('Notes');
  notes.enableMultiline();
  notes.addToPage(page, beside(333, 370, 68));
  notes.setFontSize(LETTERS);
  write(t.chairs, '700 14px', 447, 30);
  form.createCheckBox('Chairs').addToPage(page, {
    x: rtl ? WIDTH - MARGIN - 20 : MARGIN,
    y: HEIGHT - 452,
    width: 20,
    height: 20,
  });

  const background = await doc.embedPng(dataUrlToUint8Array(canvas.toDataURL('image/png')));
  page.drawImage(background, { x: 0, y: 0, width: WIDTH, height: HEIGHT });
  return await doc.save();
}
