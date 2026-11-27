import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { addDays, formatDay, isDateStr, localDate } from '../../shared/dates.ts';
import { buildSaveDay, dayToProposal, reviewProblems } from '../../shared/review.ts';
import type { DayRecord, Domain, Magic, Proposal, SkillWithStats } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useDay, useDomains, useMagics, useRefreshAll } from '../lib/hooks.ts';
import { MicButton } from '../components/MicButton.tsx';
import { Review } from '../components/Review.tsx';

type Stage = 'write' | 'reading' | 'review';

/** The evening talk-through. The page is keyed by date, so changing the day starts it fresh. */
export function FireView() {
  const { date: param } = useParams();
  const date = param && isDateStr(param) ? param : localDate();
  return <FireDay key={date} date={date} />;
}

function FireDay({ date }: { date: string }) {
  const day = useDay(date);
  const magics = useMagics();
  const domains = useDomains();
  if (day.isLoading || magics.isLoading || domains.isLoading) return <p className="muted">Loading…</p>;
  if (day.isError || magics.isError || !magics.data) return <p className="error">Couldn’t load this day: {((day.error ?? magics.error) as Error)?.message}</p>;
  return <FireBody date={date} day={day.data ?? null} magics={magics.data.magics} skills={magics.data.skills} domains={domains.data?.domains ?? []} />;
}

function FireBody({ date, day, magics, skills, domains }: { date: string; day: DayRecord | null; magics: Magic[]; skills: SkillWithStats[]; domains: Domain[] }) {
  const navigate = useNavigate();
  const refresh = useRefreshAll();
  const today = localDate();
  const alreadySaved = day?.status === 'saved';

  const [stage, setStage] = useState<Stage>(alreadySaved ? 'review' : 'write');
  const [transcript, setTranscript] = useState(day?.transcript ?? '');
  const [proposal, setProposal] = useState<Proposal | null>(alreadySaved && day ? dayToProposal(day, magics) : null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(alreadySaved);

  /* The words are kept as they're said, so a closed tab or a failed Claude call loses nothing. */
  const lastSent = useRef(day?.transcript ?? '');
  const latest = useRef(transcript);
  latest.current = transcript;
  useEffect(() => {
    if (stage !== 'write' || transcript === lastSent.current) return;
    const timer = window.setTimeout(() => {
      api.saveTranscript(date, transcript).then(() => { lastSent.current = transcript; }).catch(() => { /* retried on the next keystroke */ });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [transcript, stage, date]);
  useEffect(() => () => {
    if (latest.current !== lastSent.current) void api.saveTranscript(date, latest.current).catch(() => {});
  }, [date]);

  const analyze = useMutation({
    mutationFn: () => api.analyze(date, transcript),
    onMutate: () => { setStage('reading'); setError(null); },
    onSuccess: (p) => { lastSent.current = transcript; setProposal(p); setSaved(false); setStage('review'); },
    onError: (e: Error) => { setError(e.message); setStage('write'); },
  });

  const save = useMutation({
    mutationFn: () => api.saveDay(date, buildSaveDay(transcript, proposal!)),
    onSuccess: (record) => { lastSent.current = transcript; setProposal(dayToProposal(record, magics)); setSaved(true); refresh(); },
  });

  const edit = (fn: (p: Proposal) => Proposal) => { setProposal((p) => (p ? fn(p) : p)); setSaved(false); save.reset(); };

  const readAgain = () => {
    if (proposal && !saved && !window.confirm('Reading again replaces the review you’ve been editing. Carry on?')) return;
    if (proposal && saved && !window.confirm('Reading again replaces this saved day when you save it. Carry on?')) return;
    analyze.mutate();
  };

  const title = date === today ? 'Tonight at the fire' : formatDay(date);

  return (
    <div className="fire">
      <header className="page-head">
        <div>
          <h1>{title}</h1>
          <p className="muted">{date === today ? formatDay(date) : date === addDays(today, -1) ? 'Yesterday' : 'An earlier day'}</p>
        </div>
        <div className="date-pick">
          <button type="button" className="btn ghost small" onClick={() => navigate(`/fire/${addDays(date, -1)}`)} aria-label="Previous day">←</button>
          <input type="date" value={date} max={today} aria-label="Day to talk through" onChange={(e) => e.target.value && navigate(`/fire/${e.target.value}`)} />
          <button type="button" className="btn ghost small" disabled={date >= today} onClick={() => navigate(`/fire/${addDays(date, 1)}`)} aria-label="Next day">→</button>
        </div>
      </header>

      {stage === 'write' && (
        <section>
          <p className="lede">
            Talk through your day in order. Say what you did and roughly when, and how your mind felt as you did it —
            sharp, slow, wide, stuck, bright. The more you say, the more tracks there are to follow.
          </p>
          <textarea
            className="transcript"
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder="I woke up around seven and… "
            rows={14}
            aria-label="Your day, in your own words"
            autoFocus
          />
          <div className="row between">
            <MicButton value={transcript} onChange={setTranscript} />
            <span className="muted small">{transcript.trim() ? `${transcript.trim().split(/\s+/).length} words · saved as you go` : ''}</span>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="row">
            <button type="button" className="btn primary" disabled={transcript.trim().length < 20} onClick={() => analyze.mutate()}>Read my day</button>
            {proposal && <button type="button" className="btn ghost" onClick={() => setStage('review')}>Back to the review</button>}
          </div>
        </section>
      )}

      {stage === 'reading' && (
        <section className="reading" aria-live="polite">
          <div className="spinner" aria-hidden="true" />
          <p>Following the tracks…</p>
          <p className="muted small">Claude is reading your day. This can take a minute.</p>
        </section>
      )}

      {stage === 'review' && proposal && (
        <>
          <details className="said">
            <summary>What you said</summary>
            <p>{transcript}</p>
          </details>
          <Review proposal={proposal} edit={edit} magics={magics} skills={skills} domains={domains} />
          <SaveBar
            problems={reviewProblems(proposal)}
            saved={saved}
            saving={save.isPending}
            error={save.isError ? (save.error as Error).message : null}
            onSave={() => save.mutate()}
            onEditWords={() => setStage('write')}
            onReadAgain={readAgain}
          />
        </>
      )}
      {stage === 'review' && !proposal && <p className="muted">Nothing to review yet. <button type="button" className="btn link" onClick={() => setStage('write')}>Say something first.</button></p>}
    </div>
  );
}

function SaveBar({ problems, saved, saving, error, onSave, onEditWords, onReadAgain }: {
  problems: string[]; saved: boolean; saving: boolean; error: string | null;
  onSave: () => void; onEditWords: () => void; onReadAgain: () => void;
}) {
  return (
    <div className="savebar">
      <div className="savebar-msg">
        {error ? <span className="error" role="alert">{error}</span>
          : problems.length > 0 ? <span className="error">{problems[0]}</span>
          : saved ? <span className="ok">Saved. <Link to="/trail">See the trail →</Link></span>
          : <span className="muted">Nothing is saved until you press Save.</span>}
      </div>
      <button type="button" className="btn ghost" onClick={onEditWords}>Change my words</button>
      <button type="button" className="btn ghost" onClick={onReadAgain}>Read again</button>
      <button type="button" className="btn primary" disabled={saving || saved || problems.length > 0} onClick={onSave}>{saving ? 'Saving…' : saved ? 'Saved' : 'Save this day'}</button>
    </div>
  );
}
