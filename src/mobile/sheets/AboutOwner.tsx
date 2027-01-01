import { Mail } from 'lucide-react';

/** Who publishes the app and where to write. Each part is left out where the build was given nothing for it. */
export function AboutOwner({
  publisher,
  email,
  year,
  label,
  linkClass,
}: {
  publisher: string;
  email: string;
  year: number;
  label: string;
  /** How a link of the sheet looks. */
  linkClass: string;
}) {
  return (
    <>
      {publisher && (
        <>
          <p className="break-words">
            {label}: <bdi>{publisher}</bdi>
          </p>
          <p className="break-words">
            <bdi dir="ltr">© {year}</bdi> <bdi>{publisher}</bdi>
          </p>
        </>
      )}
      {email && (
        // A link like the others: the system's mail app opens it (`MobileNativePlatform.openLinksOutside`).
        <a href={`mailto:${email}`} className={linkClass}>
          <Mail aria-hidden="true" className="w-5 h-5 shrink-0" />
          <bdi dir="ltr" className="min-w-0 break-all">
            {email}
          </bdi>
        </a>
      )}
    </>
  );
}
