export default function Toasts({ toasts, onClick }) {
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.key} className={`toast ${t.level}`} onClick={() => onClick(t)}>
          <i />
          <div><b>{t.title}</b><span>{t.message}</span></div>
        </div>
      ))}
    </div>
  );
}
