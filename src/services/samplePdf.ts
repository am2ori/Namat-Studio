import { dataUrlToUint8Array, loadPdfLib } from './pdfWriter';

/**
 * Create a sample interactive PDF form with real AcroForm fields (Text fields, Checkboxes, Dropdown)
 * so the user can test interactive form filling and signing just like in Adobe Acrobat Reader.
 */
export async function createSamplePdfBytes(): Promise<Uint8Array> {
  const { PDFDocument } = await loadPdfLib();
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle('نموذج تفاعلي تجريبي - ستوديو نمط');
  pdfDoc.setAuthor('Namat Studio');

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const scale = 2;

  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(pageWidth * scale);
  canvas.height = Math.floor(pageHeight * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.direction = 'rtl';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, pageWidth, pageHeight);

  const grad = ctx.createLinearGradient(0, 0, pageWidth, 0);
  grad.addColorStop(0, '#1e3a8a');
  grad.addColorStop(1, '#2563eb');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, pageWidth, 95);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 20px "Tajawal", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('نموذج استمارة تفاعلية قابلة للتعبئة المباشرة (AcroForm)', pageWidth - 36, 48);
  ctx.font = '600 12px "Tajawal", sans-serif';
  ctx.fillText(
    'اضغط داخل أي حقل أزرق للكتابة المباشرة أو اختيار الإجابة تماماً مثل أدوبي أكروبات',
    pageWidth - 36,
    74
  );

  // Draw form labels on background
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 14px "Tajawal", sans-serif';
  ctx.fillText('الاسم الكامل:', pageWidth - 36, 152);
  ctx.fillText('رقم الهوية / السجل:', pageWidth - 36, 202);
  ctx.fillText('رقم الجوال:', pageWidth - 36, 252);
  ctx.fillText('القسم / الإدارة:', pageWidth - 36, 302);
  ctx.fillText('ملاحظات وتفاصيل الطلب:', pageWidth - 36, 360);
  ctx.fillText('أقر بصحة البيانات المدخلة أعلاه:', pageWidth - 68, 476);

  const pngBytes = dataUrlToUint8Array(canvas.toDataURL('image/png'));
  const embeddedPng = await pdfDoc.embedPng(pngBytes);
  const page = pdfDoc.addPage([pageWidth, pageHeight]);
  page.drawImage(embeddedPng, { x: 0, y: 0, width: pageWidth, height: pageHeight });

  // Add real interactive AcroForm fields using pdf-lib
  const form = pdfDoc.getForm();

  const fullNameField = form.createTextField('FullName');
  fullNameField.addToPage(page, { x: 60, y: pageHeight - 165, width: 370, height: 28 });

  const idField = form.createTextField('NationalID');
  idField.addToPage(page, { x: 230, y: pageHeight - 215, width: 200, height: 28 });

  const phoneField = form.createTextField('Phone');
  phoneField.addToPage(page, { x: 230, y: pageHeight - 265, width: 200, height: 28 });

  const deptDropdown = form.createDropdown('Department');
  deptDropdown.addOptions(['الإدارة العامة', 'الموارد البشرية', 'الشؤون المالية', 'تقنية المعلومات']);
  deptDropdown.addToPage(page, { x: 230, y: pageHeight - 315, width: 200, height: 28 });

  const notesField = form.createTextField('Notes');
  notesField.enableMultiline();
  notesField.addToPage(page, { x: 60, y: pageHeight - 438, width: 370, height: 68 });

  const agreeCheck = form.createCheckBox('AgreeTerms');
  agreeCheck.addToPage(page, { x: pageWidth - 58, y: pageHeight - 485, width: 20, height: 20 });

  return await pdfDoc.save();
}
