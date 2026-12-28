/** One short word on a button that stands in every row, and the whole name for whoever hears it. */
export function Spoken({ shown, full }: { shown: string; full: string }) {
  return (
    <>
      <span aria-hidden="true">{shown}</span>
      <span className="sr-only">{full}</span>
    </>
  );
}
