import React from 'react';
import { FileUp } from 'lucide-react';
import { say, useUiStore } from '../state/uiStore';

/** Full-screen "drop your files here" cover, shown while a file is dragged over the window. */
export const DropOverlay: React.FC = () => {
  const dragging = useUiStore((s) => s.isDraggingFileOver);
  useUiStore((s) => s.lang); // the text follows the language
  if (!dragging) return null;
  return (
    <div className="fixed inset-0 z-50 bg-blue-600/80 backdrop-blur-sm flex flex-col items-center justify-center text-white p-6 pointer-events-none">
      <FileUp className="w-16 h-16 mb-4 animate-bounce" />
      <h2 className="text-xl sm:text-3xl font-extrabold text-center">
        {say('أفلت ملف أو عدة ملفات PDF هنا لفتحها في تبويبات', 'Drop one or more PDF files here to open in tabs')}
      </h2>
    </div>
  );
};

export default DropOverlay;
