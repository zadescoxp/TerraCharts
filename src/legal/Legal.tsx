import { Site } from "@/landing/Site";
import "./legal.css";

/** When the policies last changed. Update it with any change of meaning. */
export const UPDATED = "18 December 2026";
export const CONTACT = "info@kadeandco.xyz";
export const Mail = () => <a href={`mailto:${CONTACT}`}>{CONTACT}</a>;

export function Legal({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Site>
      <main className="legal">
        <h1>{title}</h1>
        <p className="legal-date">Last updated {UPDATED}</p>
        {children}
      </main>
    </Site>
  );
}
