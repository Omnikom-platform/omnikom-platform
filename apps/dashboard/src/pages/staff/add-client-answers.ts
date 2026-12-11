// The answers a client already has (business_answers, read as the caller: RLS lets staff at aal2 in an open window see them, as run-data.ts does for the run screen).
import { supabase } from '../../supabase';
import { answerFromRow, type AnswerRow } from './AddClient.model';
import type { Answer } from './AddClient.model';

type Reader = { from: (t: string) => any };   // eslint-disable-line @typescript-eslint/no-explicit-any

const COLS = 'id,question,item,value,source,by_step,confirmed_at';

export async function readAnswers(ws: string, db: Reader = supabase): Promise<Answer[]> {
  const r = await db.from('business_answers').select(COLS).eq('workspace_id', ws);
  if (r.error) throw r.error;
  return ((r.data ?? []) as AnswerRow[]).map(answerFromRow);
}
