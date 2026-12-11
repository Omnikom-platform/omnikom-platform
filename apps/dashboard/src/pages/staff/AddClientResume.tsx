import { useEffect } from 'react';
import { useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { t } from '../../plan';
import { useClientBoard } from '../../data';
import { UNREACHABLE } from '../../lib/problems';
import { Skeleton } from '../../Skeleton';
import { AddClient } from './AddClient';
import { readAnswers } from './add-client-answers';
import { firstOpenStep } from './AddClient.model';

/** /staff/add/$ws: the add-client wizard for a client that exists, opened at its first unanswered step with the answers given (a first save that failed half way, or an add left unfinished). */
export function AddClientResume() {
  const { ws } = useParams({ strict: false }) as { ws: string };
  const board = useClientBoard(ws);
  const answers = useQuery({ queryKey: ['add-client-answers', ws], retry: false, gcTime: 0, queryFn: () => readAnswers(ws) });
  useEffect(() => { document.title = t('DP-1.7-13', 'Add a client'); }, []);
  const client = board.data?.[0];
  if (board.error || answers.error || (board.isSuccess && !client)) return <p role="alert" data-plan="DP-1.2s-07">{UNREACHABLE}</p>;
  if (!client || !answers.data) return <Skeleton />;
  return <AddClient resume={{ ws: client.id, biz: { name: client.name, industry: client.industry }, answers: answers.data, step: firstOpenStep(answers.data) }} />;
}
