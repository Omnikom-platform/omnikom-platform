import { Link } from '@tanstack/react-router';
import css from './Staff.module.css';

/** The run screen: not built yet (DP-1.7-14). */
export function Run() {
  return (
    <section className={css.page}>
      <h1 data-plan="DP-1.7-14">Run</h1>
      <p data-plan="DP-1.7-14">This screen is not built yet.</p>
      <p><Link to="/staff" className={css.link} data-plan="DP-1.7-14">Back to the clients</Link></p>
    </section>
  );
}
