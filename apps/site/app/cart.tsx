/** The cart of one aisle, with its name on the basket. The same one takes you there and waits for you there. */
export const Cart = ({ n, sign }: { n: number; sign: string }) => (
  <span className="cart">
    <svg viewBox="0 0 160 124" aria-hidden="true">
      <path d="M150 9h-14l-20 84H36" /><path className="grip" d="M142 9h14" />
      <path className="basket" d="M8 22h117a5 5 0 0 1 5 6l-12 48a8 8 0 0 1-8 6H31a8 8 0 0 1-8-6L3 28a5 5 0 0 1 5-6z" />
      <path d="M48 93v8M106 93v8" />
      <g className="wheel"><circle cx="48" cy="109" r="9" /><path d="M48 104v10M43 109h10" /></g>
      <g className="wheel"><circle cx="106" cy="109" r="9" /><path d="M106 104v10M101 109h10" /></g>
    </svg>
    <span className="load"><small>מעבר {n}</small>{sign}</span>
  </span>
);
