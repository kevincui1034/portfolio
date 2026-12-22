import { getImageProps } from "next/image";
import film from "@/lib/film/site.json";
import { timeline } from "@/lib/film/scroll";
import { Arrow } from "./Header";
import Plan from "./Plan";
import Stage from "./Stage";

const MAIL = "mailto:kevincui1034@gmail.com";
const RESUME = "/kevincui_resume.pdf";

/*
  What the room cards say, one per room of the film, in the order he walks through them.
  `reconstruction` labels the childhood rooms. `alt` describes the room's still for the version without the film.
*/
const ROOMS = {
  first: {
    name: "Living room",
    alt: "A living room at dawn. A toddler holds on to a low round table and looks at the open door.",
  },
  eight: {
    name: "Bedroom, about eight",
    reconstruction: true,
    what: "No footage survives.",
    text: ["Early builds had stability issues."],
    alt: "A boy on tiptoe places the last plank on a wooden tower taller than he is.",
  },
  fifteen: {
    name: "Bedroom, about fifteen",
    reconstruction: true,
    text: ["It’s late on a school night. The homework is open in another window."],
    alt: "Late at night a teenager in headphones types at two monitors, orange light coming through the blinds.",
  },
  sjsu: {
    name: "San Jose State University",
    what: "B.S. Data Science",
    text: [
      "Most of the degree was getting data clean enough to trust. For one project I fine-tuned a language model on Yelp reviews, so you can search for a drink and see which shops people love for it.",
    ],
    facts: [
      ["5 GB", "of Yelp reviews behind that project, Next Boba"],
      ["3 layers", "of our Pokémon predictor were mine, the data, the models, and the app"],
    ],
    alt: "A classroom in hard afternoon sun. A student draws a line through a scatter plot on the whiteboard.",
  },
  vtn: {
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
    alt: "A machine shop with its roll-up door open to the sun. He stands at a CNC machine with a tablet.",
  },
  janusly: {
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
    alt: "A loft studio in golden evening light. He frames a phone on a tripod, aimed at a small product set.",
  },
  hackathons: {
    name: "Hackathons",
    what: "2026. Lit by laptops.",
    text: ["Each of these started as an empty repo and was a working demo before the clock ran out."],
    list: [
      ["Reunion", "https://vacaylog.vercel.app/", "2 days, team of six. Reads a group chat’s plans and finds the weekend everyone is free."],
      ["Parallax", "https://parallax-tawny-xi.vercel.app/", "4 hours, team of two. Turns one product photo into an exploded 3D diagram you can question."],
      ["Preflight", "https://preflight.butterbase.dev/", "1 day, solo. Reads a repo as a graph and says whether it will survive the deploy."],
    ],
    alt: "A hall of long tables at three in the morning, lit by laptops. He types while almost everyone else has gone.",
  },
  fm: {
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
    alt: "An office before dawn, half the lights on. He stands at a glass server closet, his face reflected in it.",
  },
  next: {
    name: "Next room",
    what: "Materials to be confirmed",
    text: [
      "I’m building Janusly, and I’m open to the right opportunity. The kind I’d move for is a team making an AI product, where I’d own the work from the schema to the person using it.",
    ],
    links: [
      ["Email me", MAIL, "button"],
      ["LinkedIn", "https://www.linkedin.com/in/kevincui-datascientist/"],
      ["Résumé", RESUME],
    ],
    alt: "An empty office at sunrise. He puts his bag on the desk, turns around and smiles.",
  },
};

// The first room's id is "top": the start of the walk is the top of the page.
const anchor = (id) => (id === "first" ? "top" : id);
const external = (href) => (href.startsWith("http") ? { target: "_blank", rel: "noopener" } : {});

/** A room's still, the wide one or the tall one depending on the screen. */
function Still({ room, alt, first }) {
  const common = { alt, sizes: "100vw", unoptimized: true };
  const { props: tall } = getImageProps({ ...common, src: room.still.tall, width: film.size.tall[0], height: film.size.tall[1] });
  const { props: wide } = getImageProps({
    ...common,
    src: room.still.wide,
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

const two = (n) => String(n).padStart(2, "0");

function Label({ id, copy, n, of }) {
  const title = `${id}-title`;
  return (
    <section className="label" aria-labelledby={title} data-label>
      <p className="label-top">
        <span className="count" aria-hidden="true">
          {two(n)} / {two(of)}
        </span>
        {copy.reconstruction && <span className="label-note">Reconstruction</span>}
      </p>
      <h2 id={title}>{copy.name}</h2>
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

/*
  His name, painted on the wall of the first room, and the lines under it. Each piece marked data-wall is carried by
  the wall on its own: the paint is multiplied into the picture, the pills over it are not.
*/
function Wall() {
  return (
    <>
      <h1 className="name" data-wall>
        <span>Kevin</span> <span>Cui</span>
      </h1>
      <section className="lead label" aria-label="Introduction" data-label>
        <p className="lead-open" data-wall>
          <span className="chip chip-open">Open to the right opportunity</span>
        </p>
        <p className="lead-text" data-wall>
          Full-stack AI engineer in San Jose, California. I’m&nbsp;building Janusly.
        </p>
        <p className="label-links lead-links" data-wall>
          <a className="pill pill-dark" href="#work">
            Straight to the work
          </a>
          <a className="pill pill-glass" href={RESUME}>
            Résumé
          </a>
          <a className="pill pill-glass lead-mail" href={MAIL}>
            Email
          </a>
        </p>
      </section>
    </>
  );
}

// Where his head, the door and the top of the skirting are on the first frame, as fractions of the picture, per format.
const nameBox = Object.fromEntries(
  Object.entries(film.name).flatMap(([format, { head, door, floor }]) => [
    [`--head-${format}`, head],
    [`--door-${format}`, door],
    [`--floor-${format}`, floor],
  ]),
);

const Film = () => {
  const { total } = timeline(film.timeline);
  const [fx, fy] = film.rooms[0].focus.wide;
  const [tx, ty] = film.rooms[0].focus.tall;
  const names = film.rooms.map(({ id }) => ({ id: anchor(id), name: ROOMS[id].name }));

  return (
    <div
      className="film"
      data-film
      style={{ "--screens": total.toFixed(3), "--fx-wide": fx, "--fy-wide": fy, "--fx-tall": tx, "--fy-tall": ty, ...nameBox }}
    >
      <div className="film-track" data-track>
        <div className="film-frame" data-frame>
          <canvas className="film-canvas" aria-hidden="true" data-canvas />
          <ol className="rooms">
            {film.rooms.map((room, i) => (
              <li
                key={room.id}
                id={anchor(room.id)}
                className={`room room-${room.id}`}
                data-room={room.id}
                data-card={room.card ?? undefined}
                data-poster={i === 0 ? "" : undefined}
              >
                <div className="room-view">
                  <Still room={room} alt={ROOMS[room.id].alt} first={i === 0} />
                  {i === 0 && <Wall />}
                </div>
                {i > 0 && <Label id={room.id} copy={ROOMS[room.id]} n={i + 1} of={film.rooms.length} />}
              </li>
            ))}
          </ol>
          <Plan names={names} />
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
