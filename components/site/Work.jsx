import Image from "next/image";
import { Arrow } from "./Header";

/* What he works on now, in this order: Janusly, then Nostavio. */
const JANUSLY = {
  id: "janusly",
  name: "Janusly",
  what: "Founding engineer, April 2026 to now",
  text: "Janusly shows creators what’s working in short-form video, then helps them make their own version. I own the whole product, from the render pipeline to the billing, and the recovery that refunds a customer when a model provider fails.",
  stack: "Next.js, TypeScript, Postgres, Stripe, Redis",
  facts: [
    ["90%", "less spent on external APIs, with feeds under 100 ms"],
    ["75%", "lower model input cost from context caching"],
  ],
  links: [["janusly.com", "https://janusly.com"]],
};

const NOSTAVIO = {
  id: "nostavio",
  name: "Nostavio",
  what: "Since November 2026. Rust and Tauri on the desktop, Next.js on the web",
  text: "A Windows app that applies for jobs from your own PC and shows its work. It reads openings from Greenhouse, Lever, and Ashby, tailors a one-page résumé from your own material, and fills in the form. It never submits until you approve.",
  facts: [
    ["Local", "so résumés, answers, and passwords stay on your PC"],
    ["Free", "and open source, in early beta"],
  ],
  links: [
    ["nostavio.com", "https://nostavio.com"],
    ["Code", "https://github.com/kevincui1034/nostavio"],
  ],
};

/* The projects, newest first, three to a row. `code` marks the ones that link to their repository. */
const PROJECTS = [
  ["Proofjury", "https://proofjury.vercel.app/", "Wraps the deploy command and runs 12 checks first. If one fails, the deploy stops.", "Python, Typer, pytest, Claude Code", "July 2026", "proofjury"],
  ["Preflight", "https://preflight.butterbase.dev/", "Reads a repo as a graph and says whether it will survive the deploy.", "Python, FastAPI, Neo4j, Daytona", "July 2026", "preflight"],
  ["Parallax", "https://parallax-tawny-xi.vercel.app/", "Turns one product photo into an exploded 3D diagram you can question.", "FastAPI, Three.js, Pydantic", "June 2026", "parallax"],
  ["Reunion", "https://vacaylog.vercel.app/", "Reads a group chat’s plans and finds the weekend everyone is free.", "TypeScript, Next.js, Swift", "June 2026", "reunion"],
  ["Kyujin", "https://kyujin.dev/", "Sorts job-application email in Gmail and shows where each one stands.", "Next.js, Drizzle, Supabase, Gemini, Stripe", "May to June 2026", "kyujin"],
  ["Tutor Me", "https://tutor-me-tau.vercel.app", "A shared 3D classroom with AI tutors that cite what they read.", "Next.js, React Three Fiber, PartyKit, pgvector", "April 2026", "tutorme"],
  ["MiniMed", "https://github.com/kevincui1034/MiniMed", "A plain-language symptom intake that ends in a care level, never a diagnosis.", "Next.js, ElevenLabs, MiniMax", "April 2026", "minimed", "code"],
  ["Next Boba", "https://github.com/kevincui1034/boba_sentiment_analysis", "Search a drink and get shops ranked by how people feel about it.", "PyTorch, RoBERTa, FastAPI, Supabase", "March to April 2026", "nextboba", "code"],
  ["Pokémon Predictor", "https://cs163-group11.vercel.app/", "Recommends the best move, or a switch, from three years of ladder data.", "Python, scikit-learn, Dash", "2025", "pokemon"],
];

const PLUGINS = [
  ["preprod-check", "audits a codebase before launch", "https://github.com/kevincui1034/preprod-check"],
  ["cost-analysis", "finds the plans that lose money", "https://github.com/kevincui1034/cost-analysis"],
  ["resume-tailor", "fits a résumé to one job posting", "https://github.com/kevincui1034/resume-tailor-skill"],
];

const out = { target: "_blank", rel: "noopener" };

/* The picture is a link too, for the mouse. The text link is the one for the keyboard and screen readers. */
const Shot = ({ id, href, sizes, className }) => (
  <a className={className} href={href} tabIndex={-1} aria-hidden="true" {...out}>
    <Image src={`/work/${id}.webp`} alt="" width={1280} height={800} sizes={sizes} />
  </a>
);

/* The dot stays with the word before it, so no line starts with one. */
const Stack = ({ list }) => <p className="stack">{list.split(", ").join("\u00a0· ")}</p>;

const Facts = ({ facts }) => (
  <dl className="tiles">
    {facts.map(([value, meaning]) => (
      <div key={value}>
        <dt>{value}</dt>
        <dd>{meaning}</dd>
      </div>
    ))}
  </dl>
);

/* The first link is the product itself, and leads out. */
const Pills = ({ links }) => (
  <p className="pills">
    {links.map(([text, href], i) => (
      <a key={href} className={`pill ${i ? "pill-quiet" : "pill-main"}`} href={href} {...out}>
        {text}
        {i === 0 && <Arrow />}
      </a>
    ))}
  </p>
);

const Work = () => (
  <section id="work" className="work on-paper" aria-labelledby="work-title">
    <div className="shell">
      <header className="section-head">
        <p className="eyebrow">Work</p>
        <h2 id="work-title">Please touch the work</h2>
        <p className="section-lead">Most of it is live. Click around, try to break something, and tell me what you find.</p>
      </header>

      <article className="feature feature-main" aria-labelledby="janusly-name">
        <div className="feature-text">
          <p className="eyebrow">{JANUSLY.what}</p>
          <h3 id="janusly-name">{JANUSLY.name}</h3>
          <p>{JANUSLY.text}</p>
          <Stack list={JANUSLY.stack} />
          <Pills links={JANUSLY.links} />
        </div>
        <Facts facts={JANUSLY.facts} />
        <Shot className="feature-shot" id={JANUSLY.id} href={JANUSLY.links[0][1]} sizes="(min-width: 1320px) 1128px, 90vw" />
      </article>

      <article className="feature feature-flip" aria-labelledby="nostavio-name">
        <div className="feature-text">
          <p className="eyebrow">{NOSTAVIO.what}</p>
          <h3 id="nostavio-name">{NOSTAVIO.name}</h3>
          <p>{NOSTAVIO.text}</p>
          <Facts facts={NOSTAVIO.facts} />
          <Pills links={NOSTAVIO.links} />
        </div>
        <Shot className="feature-shot" id={NOSTAVIO.id} href={NOSTAVIO.links[0][1]} sizes="(min-width: 1320px) 900px, (min-width: 900px) 70vw, 100vw" />
      </article>

      <h3 className="projects-title">Projects</h3>
      <ul className="projects">
        {PROJECTS.map(([name, href, what, stack, when, id, code]) => (
          <li key={id} className="project">
            <Shot className="project-shot" id={id} href={href} sizes="(min-width: 1100px) 31vw, (min-width: 680px) 46vw, 100vw" />
            <div className="project-head">
              <h4>{name}</h4>
              <span className="project-when">{when}</span>
            </div>
            <p className="project-what">{what}</p>
            <div className="project-foot">
              <Stack list={stack} />
              <a className="link project-link" href={href} {...out}>
                {code ? "Code" : "Try it"}
                <span className="vh"> ({name})</span>
                <Arrow />
              </a>
            </div>
          </li>
        ))}
      </ul>

      <section className="plugins" aria-labelledby="plugins-title">
        <h3 id="plugins-title">Plugins for Claude Code</h3>
        <ul>
          {PLUGINS.map(([name, what, href]) => (
            <li key={name}>
              <a href={href} {...out}>
                <span className="plugin-name">{name}</span> <span className="plugin-what">{what}</span>
                <Arrow />
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  </section>
);

export default Work;
