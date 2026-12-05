export function DetailList({
  items,
}: {
  items: Array<{ term: string; description: React.ReactNode }>;
}) {
  return (
    <dl className="vrm-detail-list">
      {items.map((item) => (
        <div key={item.term}>
          <dt>{item.term}</dt>
          <dd>{item.description}</dd>
        </div>
      ))}
    </dl>
  );
}
