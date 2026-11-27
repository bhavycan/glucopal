const n = (v) => Number(v || 0).toLocaleString();

export default function DatasetCards({ datasets = [] }) {
  return (
    <div className="dataset-grid">
      {datasets.map((d) => (
        <div key={d.name} className={`card dataset ${d.used ? '' : 'unused'}`}>
          <div className="row" style={{ gap: 8 }}>
            <strong className="grow">{d.name}</strong>
            <span className={`chip ${d.kind === 'external' ? 'model-tag' : 'taken'}`}>{d.kind === 'external' ? 'External' : 'Simulated'}</span>
          </div>
          <div className="small">{d.used ? `${n(d.rows)} rows · ${n(d.patients)} patients · ${d.usedFor}` : `Not downloaded yet · run npm run data (for ${d.usedFor})`}</div>
          <div className="small muted cite">{d.citation}</div>
        </div>
      ))}
    </div>
  );
}
