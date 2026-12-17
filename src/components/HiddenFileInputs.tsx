import React, { useEffect, useRef } from 'react';
import { insertImageFile } from '../actions/annotations';
import { openFilesIntoTabs } from '../actions/documents';
import { registerFileInputs } from '../services/fileChooser';

/** The two hidden file inputs: PDF files to open in tabs, and a picture to place on the page. */
export const HiddenFileInputs: React.FC = () => {
  const pdfRef = useRef<HTMLInputElement | null>(null);
  const imageRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    registerFileInputs({ pdf: pdfRef.current, image: imageRef.current });
    return () => registerFileInputs({ pdf: null, image: null });
  }, []);

  return (
    <>
      <input
        ref={imageRef}
        type="file"
        accept="image/*"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) insertImageFile(file);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={pdfRef}
        type="file"
        accept="application/pdf"
        multiple
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void openFilesIntoTabs(e.target.files);
          }
          e.target.value = '';
        }}
        className="hidden"
      />
    </>
  );
};

export default HiddenFileInputs;
