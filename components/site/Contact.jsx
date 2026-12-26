import { Door } from "./Header";

const MAIL = "kevincui1034@gmail.com";

const LINKS = [
  ["LinkedIn", "https://www.linkedin.com/in/kevincui-datascientist/"],
  ["GitHub", "https://github.com/kevincui1034"],
  ["X", "https://x.com/kevincui_dev"],
  ["Instagram", "https://www.instagram.com/aku.kevinc/"],
  ["TikTok", "https://www.tiktok.com/@kevincuidev"],
  ["Résumé", "/kevincui_resume.pdf"],
];

/* The way out: the page ends in black, by the door from the icon, with the credit at its foot. */
const Contact = () => (
  <section id="contact" className="contact" aria-labelledby="contact-title">
    <div className="shell">
      <div className="exit">
        <Door className="exit-door" />
        <p className="eyebrow">Contact</p>
        <h2 id="contact-title">Exit through the inbox</h2>
        <p className="section-lead">I’m open to the right opportunity, and happy to talk about AI products either way.</p>
        <p className="exit-mail">
          <a className="pill pill-main" href={`mailto:${MAIL}`}>
            kevincui1034<wbr />@gmail.com
          </a>
        </p>
        <ul className="exit-links">
          {LINKS.map(([text, href]) => (
            <li key={text}>
              <a href={href} target="_blank" rel="noopener">
                {text}
              </a>
            </li>
          ))}
        </ul>
        <p className="exit-again">
          <a className="link" href="#top">
            Climb it again
            <span className="arrow" aria-hidden="true">
              ↑
            </span>
          </a>
        </p>
      </div>
      <footer className="credit">
        <p>
          I blocked the film out in Blender and generated its pixel art from those frames with AI image and video
          models.
        </p>
      </footer>
    </div>
  </section>
);

export default Contact;
