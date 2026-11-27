export default function Placeholder({ title, text }) {
  return (
    <main className="page">
      <h1 className="page-title">{title}</h1>
      <div className="card empty">{text}</div>
    </main>
  );
}
