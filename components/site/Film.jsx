import { getImageProps } from "next/image";
import film from "@/lib/film/site.json";
import { timeline } from "@/lib/film/scroll";
import Gear, { GearIcon } from "./Gear";
import { Arrow } from "./Header";
import Stage from "./Stage";

const MAIL = "mailto:kevincui1034@gmail.com";
const RESUME = "/kevincui_resume.pdf";

/*
  What the cards say, one per level of the film, in order. `rank` is the left of a card's top row, `gear` the right of
  it. `alt` describes the level's still for the version without the film.
*/
const LEVELS = {
  first: {
    rank: "Level 1",
    gear: "No gear yet",
    name: "Start",
    alt: "A mountain road before dawn. A man in a plain linen tunic stands at the foot of the first steps, looking up at a stone gate.",
  },
  sjsu: {
    rank: "Level 2",
    gear: "Spellbook",
    name: "San Jose State University",
    what: "B.S. Data Science",
    text: [
      "Most of the degree was getting data clean enough to trust. For one project I fine-tuned a language model on Yelp reviews, so you can search for a drink and see which shops people love for it.",
    ],
    facts: [
      ["5 GB", "of Yelp reviews behind that project, Next Boba"],
      ["3 layers", "of our Pokémon predictor were mine, the data, the models, and the app"],
    ],
    alt: "Morning at a mountain academy. He reads a long scroll while open books hang in the air around him, a spellbook now at his hip.",
  },
  vtn: {
    rank: "Level 3",
    gear: "Gauntlets",
    name: "VTN Manufacturing",
    what: "Full-stack software engineering intern, May to August 2025",
    text: [
      "Every machine on this floor writes down what it does. I built the dashboard that turned those logs into runtime, downtime, and defects. Operators and managers used it every day.",
    ],
    facts: [
      ["5+ years", "of CNC logs moved into Postgres"],
      ["6 hours", "of reporting saved each week"],
      ["10%", "cut in revenue leaks"],
    ],
    alt: "Midday at a forge. He hammers a glowing bar on an anvil, steel gauntlets on his hands.",
  },
  janusly: {
    rank: "Level 4",
    gear: "Sword",
    name: "Janusly",
    what: "Founding engineer, April 2026 to now",
    text: [
      "Janusly shows creators what’s working in short-form video, then helps them make their own version. I own the whole product, from the render pipeline to the billing, and the recovery that refunds a customer when a model provider fails.",
    ],
    facts: [
      ["90%", "less spent on external APIs, with feeds under 100 ms"],
      ["75%", "lower model input cost from context caching"],
    ],
    links: [["janusly.com", "https://janusly.com"]],
    alt: "Golden evening in an enchanter’s workshop. He holds up a sword with a ring of light around its blade, before two tall mirrors under a keystone of two faces.",
  },
  hackathons: {
    rank: "Level 5",
    gear: "Boots",
    name: "Hackathons",
    what: "2026. Lit by laptops.",
    text: ["Each of these started as an empty repo and was a working demo before the clock ran out."],
    list: [
      ["Reunion", "https://vacaylog.vercel.app/", "2 days, team of six. Reads a group chat’s plans and finds the weekend everyone is free."],
      ["Parallax", "https://parallax-tawny-xi.vercel.app/", "4 hours, team of two. Turns one product photo into an exploded 3D diagram you can question."],
      ["Preflight", "https://preflight.butterbase.dev/", "1 day, solo. Reads a repo as a graph and says whether it will survive the deploy."],
    ],
    alt: "Night. Benches of glowing cauldrons under a tall hourglass. He stirs one, in armored boots.",
  },
  fm: {
    rank: "Level 6",
    gear: "Armor",
    name: "FM Industries",
    what: "IT Specialist, August to December 2026",
    text: [
      "FM makes precision parts for chip equipment in Fremont. I built its private AI platform as the only engineer and product owner, and took it company-wide in a month. Staff asked it questions, searched past fixes, and described the dashboards they wanted. The model and the data never left the building.",
    ],
    facts: [
      ["1 server", "ran the whole platform"],
      ["1.84×", "faster responses with speculative decoding"],
      ["2,500", "automated tests on every dashboard change"],
    ],
    alt: "Before dawn at a stone keep. He stands guard in a chest plate and pauldrons, one great crystal glowing behind an iron lattice.",
  },
  now: {
    rank: "Max level",
    gear: "Cloak",
    name: "Now",
    text: ["I’m building Janusly, and I’m open to the right opportunity."],
    alt: "Sunrise on the summit. He stands in full gear, a dark cloak moving in the wind.",
  },
  next: {
    rank: "Boss",
    name: "The next thing",
    text: ["The kind I’d move for is a team making an AI product, where I’d own the work from the schema to the person using it."],
    links: [
      ["Email me", MAIL, "button"],
      ["LinkedIn", "https://www.linkedin.com/in/kevincui-datascientist/"],
      ["Résumé", RESUME],
    ],
    alt: "Seen from behind, he stands small at the cliff edge, sword in hand. Across the chasm a dragon spreads its wings over him.",
  },
};

// The first level's id is "top": the start of the film is the top of the page.
const anchor = (id) => (id === "first" ? "top" : id);
const external = (href) => (href.startsWith("http") ? { target: "_blank", rel: "noopener" } : {});

/** A level's still, the wide one or the tall one depending on the screen. */
function Still({ level, alt, first }) {
  const common = { alt, sizes: "100vw", unoptimized: true };
  const { props: tall } = getImageProps({ ...common, src: level.still.tall, width: film.size.tall[0], height: film.size.tall[1] });
  const { props: wide } = getImageProps({
    ...common,
    src: level.still.wide,
    width: film.size.wide[0],
    height: film.size.wide[1],
    ...(first ? { loading: "eager", fetchPriority: "high" } : { loading: "lazy" }),
  });
  return (
    <picture className="still">
      <source media="(orientation: portrait)" srcSet={tall.srcSet ?? tall.src} width={tall.width} height={tall.height} />
      <img {...wide} alt={alt} />
    </picture>
  );
}

/** The top row of a card: the level on the left, and what he has gained by then on the right. */
const Top = ({ copy, gear }) => (
  <p className="label-top">
    <span className="count">{copy.rank}</span>
    {copy.gear && (
      <span className="label-gear">
        {gear && <GearIcon name={gear} />}
        {copy.gear}
      </span>
    )}
  </p>
);

/** A level's card. The last level's name is on the boss plate, so its card has no title of its own. */
function Card({ id, copy, gear, titled }) {
  const title = `${id}-title`;
  return (
    <section className="label" aria-labelledby={title} data-label>
      <Top copy={copy} gear={gear} />
      {titled && <h2 id={title}>{copy.name}</h2>}
      {copy.what && <p className="label-what">{copy.what}</p>}
      {copy.text.map((t) => (
        <p key={t}>{t}</p>
      ))}
      {copy.list && (
        <ul className="label-list">
          {copy.list.map(([name, href, what]) => (
            <li key={name}>
              <a className="link" href={href} {...external(href)}>
                {name}
              </a>
              <span className="label-about">, {what}</span>
            </li>
          ))}
        </ul>
      )}
      {copy.facts && (
        <dl className="tiles">
          {copy.facts.map(([value, meaning]) => (
            <div key={value}>
              <dt>{value}</dt>
              <dd>{meaning}</dd>
            </div>
          ))}
        </dl>
      )}
      {copy.links && (
        <p className="label-links">
          {copy.links.map(([text, href, kind]) => (
            <a key={href} href={href} className={kind === "button" ? "pill pill-main" : "link"} {...external(href)}>
              {text}
              {kind !== "button" && <Arrow />}
            </a>
          ))}
        </p>
      )}
    </section>
  );
}

/** The first level's card, under his name. */
const FirstCard = ({ copy }) => (
  <section className="label lead" aria-label="Introduction" data-label data-on="">
    <Top copy={copy} />
    <p className="lead-open">
      <span className="chip chip-open">Open to the right opportunity</span>
    </p>
    <p>Full-stack AI engineer in San Jose, California. I’m&nbsp;building Janusly.</p>
    <p className="label-links">
      <a className="pill pill-main" href="#work">
        Straight to the work
      </a>
      <a className="pill pill-quiet" href={RESUME}>
        Résumé
      </a>
      <a className="pill pill-quiet lead-mail" href={MAIL}>
        Email
      </a>
    </p>
  </section>
);

const Film = () => {
  const { total } = timeline(film.timeline);

  return (
    <div className="film" data-film style={{ "--screens": total.toFixed(3) }}>
      <div className="film-track" data-track>
        <div className="film-frame" data-frame>
          <canvas className="film-canvas" aria-hidden="true" data-canvas />
          <ol className="levels">
            {film.levels.map((level, i) => {
              const { id, gear, card, focus } = level;
              const copy = LEVELS[id];
              const first = i === 0, last = i === film.levels.length - 1;
              return (
                <li
                  key={id}
                  id={anchor(id)}
                  className={`level level-${id}`}
                  data-level={id}
                  data-card={card}
                  data-rank={copy.rank}
                  data-name={copy.name}
                  data-poster={first ? "" : undefined}
                  style={{ "--fx-wide": focus.wide[0], "--fy-wide": focus.wide[1], "--fx-tall": focus.tall[0], "--fy-tall": focus.tall[1] }}
                >
                  <div className="level-view">
                    <Still level={level} alt={copy.alt} first={first} />
                    {first && (
                      <h1 className="title" data-title>
                        <span>Kevin</span> <span>Cui</span>
                      </h1>
                    )}
                    {last && (
                      <h2 className="boss" id={`${id}-title`} data-boss>
                        {copy.name}
                        <span className="boss-bar" />
                      </h2>
                    )}
                  </div>
                  {first ? <FirstCard copy={copy} /> : <Card id={id} copy={copy} gear={gear} titled={!last} />}
                </li>
              );
            })}
          </ol>
          <Gear rank={LEVELS.first.rank} name={LEVELS.first.name} />
          <p className="hint" aria-hidden="true" data-hint>
            Scroll
          </p>
        </div>
      </div>
      <Stage />
    </div>
  );
};

export default Film;
