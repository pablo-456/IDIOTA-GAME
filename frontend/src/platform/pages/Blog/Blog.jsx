import { blogSections } from './blogData';
import './Blog.css';

export default function Blog({ onBack }) {
  return (
    <div className="blog">
      <button type="button" className="blog__back" onClick={onBack}>
        ← Volver
      </button>

      <header className="blog__header">
        <div className="blog__crown" aria-hidden="true">♛</div>
        <h1 className="blog__title">Baraja Maestra</h1>
        <p className="blog__tagline">Reglas y guía oficial de la plataforma de cartas</p>
        <div className="blog__divider">
          <span>♠</span><span>♥</span><span>♦</span><span>♣</span>
        </div>
      </header>

      <main className="blog__content">
        {blogSections.map((section, i) => (
          <section key={i} className="blog__section">
            <h2 className="blog__section-title">{section.title}</h2>
            <div className="blog__placeholder">
              {section.paragraphs.map((p, j) => (
                <p key={j}>{p}</p>
              ))}
            </div>
          </section>
        ))}
      </main>

      <footer className="blog__footer">
        <p>Baraja Maestra · Juegos de cartas multijugador en tiempo real</p>
      </footer>
    </div>
  );
}
