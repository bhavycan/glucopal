import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

/** Training loss vs validation loss per epoch: when val loss stops falling, more training only memorises. */
export default function TrainingCurve({ history }) {
  if (!history?.loss?.length) return null;
  const data = history.loss.map((loss, i) => ({ epoch: i + 1, loss, valLoss: history.valLoss?.[i] }));
  return (
    <div style={{ width: '100%', height: 200 }} aria-label="Training curve">
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
          <CartesianGrid stroke="#e7f0ee" vertical={false} />
          <XAxis dataKey="epoch" tick={{ fontSize: 11, fill: '#5d7a76' }} />
          <YAxis tick={{ fontSize: 11, fill: '#5d7a76' }} domain={['auto', 'auto']} tickFormatter={(v) => v.toFixed(2)} />
          <Tooltip formatter={(v) => v.toFixed(3)} labelFormatter={(e) => `Epoch ${e}`} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Line name="Training loss" dataKey="loss" stroke="#0e9f8e" strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line name="Validation loss" dataKey="valLoss" stroke="#e8a33d" strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
