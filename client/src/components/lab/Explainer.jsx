/** A short plain-language note for whoever is presenting this screen. */
export default function Explainer({ children }) {
  return (
    <div className="explainer small">
      <strong>What's happening here</strong>
      <div>{children}</div>
    </div>
  );
}
