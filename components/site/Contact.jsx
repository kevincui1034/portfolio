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
            Walk it again
            <span className="arrow" aria-hidden="true">
              ↑
            </span>
          </a>
        </p>
      </div>
      <footer className="credit">
        <p>
          I built the rooms in Blender and generated the film from them with AI image and video models. The poses it
          started from come from the CMU Graphics Lab Motion Capture Database at{" "}
          <a className="link" href="https://mocap.cs.cmu.edu/" target="_blank" rel="noopener">
            mocap.cs.cmu.edu
          </a>
          , which was created with funding from NSF EIA-0196217.
        </p>
      </footer>
    </div>
  </section>
);

export default Contact;
