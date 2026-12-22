import film from "@/lib/film/site.json";

/*
  The floor plan, like the map you get at the desk. Drawn from the film's own plan: walls, doors swinging the way
  they open, windows, and his walk. lib/film/stage.js fills the room the camera is in and moves him along.
*/
const Plan = ({ names }) => {
  const { box, walls, glass, swings, walk, rooms } = film.plan;
  const [bx, by, bw, bh] = box;
  const pct = (v, from, size) => `${(((v - from) / size) * 100).toFixed(3)}%`;
  const line = walk.map(([, x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("");
  const [, x0, y0, d0] = walk[0];
  const him = (
    <>
      <circle r="0.62" />
      <path d="M0 -1.55 0.5 -0.5H-0.5Z" />
    </>
  );

  return (
    <nav className="plan" aria-label="Floor plan" data-plan>
      <button className="plan-toggle" type="button" aria-expanded="false" aria-controls="plan-map" data-plan-toggle>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3.5 4.5h17v15h-17zM10.5 4.5v6.5M3.5 11h4M14 11h6.5M14 11v8.5" />
        </svg>
        <span className="vh">Floor plan</span>
      </button>
      <div className="plan-map" id="plan-map">
        <div className="plan-drawing" style={{ aspectRatio: `${bw} / ${bh}`, "--plan-ratio": (bw / bh).toFixed(4) }}>
          <svg viewBox={box.join(" ")} aria-hidden="true" focusable="false">
            <defs>
              <clipPath id="plan-here">
                <rect data-plan-clip x={rooms[0][0]} y={rooms[0][1]} width={rooms[0][2]} height={rooms[0][3]} />
              </clipPath>
            </defs>
            {rooms.map(([x, y, w, h], i) => (
              <rect key={i} className="plan-room" x={x} y={y} width={w} height={h} data-plan-rect data-here={i === 0 ? "" : undefined} />
            ))}
            <path className="plan-glass" d={glass} />
            <path className="plan-swing" d={swings} />
            <path className="plan-walls" d={walls} />
            <path className="plan-walk" d={line} pathLength="1" data-plan-walk />
            <g className="plan-him" transform={`translate(${x0} ${y0}) rotate(${d0})`} data-plan-him>
              {him}
            </g>
            <g clipPath="url(#plan-here)" className="plan-inside">
              <path className="plan-walk" d={line} pathLength="1" data-plan-walk />
              <g className="plan-him" transform={`translate(${x0} ${y0}) rotate(${d0})`} data-plan-him>
                {him}
              </g>
            </g>
          </svg>
          <ol className="plan-rooms">
            {rooms.map(([x, y, w, h], i) => {
              const { id, name } = names[i];
              return (
                <li key={id}>
                  <a
                    href={`#${id}`}
                    data-plan-room
                    data-name={name}
                    aria-current={i === 0 ? "location" : undefined}
                    title={name}
                    style={{ left: pct(x, bx, bw), top: pct(y, by, bh), width: pct(x + w, x, bw), height: pct(y + h, y, bh) }}
                  >
                    <span className="vh">{name}</span>
                  </a>
                </li>
              );
            })}
          </ol>
        </div>
        <p className="plan-where" aria-hidden="true">
          <span className="count" data-plan-count>
            01 / {String(names.length).padStart(2, "0")}
          </span>
          <span data-plan-where>{names[0].name}</span>
        </p>
      </div>
    </nav>
  );
};

export default Plan;
