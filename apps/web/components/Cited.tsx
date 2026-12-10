import { Fragment } from "react";

/** Renders note text, turning [F12] citations into links to the fact row. */
export function Cited({ text }: { text: string }) {
  const parts = text.split(/(\[F\d+\])/g);
  return (
    <>
      {parts.map((p, i) => {
        const m = /^\[(F\d+)\]$/.exec(p);
        return m ? (
          <a key={i} className="cite" href={`#${m[1]}`} title={`Fact ${m[1]}`}>
            {m[1]}
          </a>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        );
      })}
    </>
  );
}
