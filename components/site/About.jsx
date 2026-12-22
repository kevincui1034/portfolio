import Image from "next/image";

/* The materials, a row each. School is a sentence, the others are lists. */
const MATERIALS = [
  ["Languages", "Python, TypeScript, JavaScript, SQL, PowerShell, Bash"],
  ["AI", "LLM evaluation, RAG, MCP, tool calling, structured outputs, speculative decoding, llama.cpp, PyTorch, scikit-learn"],
  ["Product", "Next.js, React, FastAPI, Node.js, Express, Three.js, Drizzle, Stripe"],
  ["Systems", "PostgreSQL, Redis, DuckDB, SQLite, Linux, Docker, CUDA, GitHub and GitLab CI"],
  [
    "School",
    "B.S. Data Science, San Jose State University. Coursework in Machine Learning, Artificial Intelligence, Data Structures and Algorithms, Database Management Systems, Information Security, Data Visualization, Probability and Statistics",
  ],
];

const About = () => (
  <section id="about" className="about on-paper" aria-labelledby="about-title">
    <div className="shell">
      <div className="about-grid">
        <figure className="portrait">
          <Image
            src="/headshot.png"
            alt="Kevin Cui, smiling, in a dark suit and round glasses"
            width={547}
            height={547}
            sizes="(min-width: 900px) 34vw, 90vw"
          />
          <figcaption className="portrait-caption">
            <b>Kevin Cui</b> <span>Photograph. Not a reconstruction.</span>
          </figcaption>
        </figure>
        <div className="about-text">
          <header className="section-head">
            <p className="eyebrow">About</p>
            <h2 id="about-title">In person</h2>
          </header>
          <p>
            I’m a software engineer with a data science background, based in San Jose. I like owning a product all the way
            through.
          </p>
          <p>
            Shipping AI has taught me that the model is rarely the hard part. The reliability around it is, so a lot of my
            work is evaluation, caching, queues, refunds, and the checks that run before anything goes live.
          </p>
        </div>
      </div>
      <section className="materials" aria-labelledby="materials-title">
        <h3 id="materials-title">Materials</h3>
        <dl>
          {MATERIALS.map(([name, list]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{list}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  </section>
);

export default About;
