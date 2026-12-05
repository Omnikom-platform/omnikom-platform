import { Link } from '@tanstack/react-router';
import css from './Staff.module.css';

/** The add-client screen: not built yet (DP-1.7-13). The route exists so the list's link lands somewhere true. */
export function AddClient() {
  return (
    <section className={css.page}>
      <h1 data-plan="DP-1.7-13">Add a client</h1>
      <p data-plan="DP-1.7-13">This screen is not built yet.</p>
      <p><Link to="/staff" className={css.link} data-plan="DP-1.7-13">Back to the clients</Link></p>
    </section>
  );
}
