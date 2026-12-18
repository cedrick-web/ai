import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Clock, Film, MessageSquare, Send } from 'lucide-react';
import { api, type ProjectReviewSession } from '../lib/api';
import { framesToTimecode } from '../lib/timeline';

export function ReviewRoomPage() {
  const { token } = useParams<{ token: string }>();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [review, setReview] = useState<ProjectReviewSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [currentSeconds, setCurrentSeconds] = useState(0);
  const [authorName, setAuthorName] = useState('');
  const [note, setNote] = useState('');
  const [posting, setPosting] = useState(false);

  const fps = 30;
  const currentFrame = Math.max(0, Math.round(currentSeconds * fps));
  const currentTimecode = framesToTimecode(currentFrame, fps);

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    api
      .getPublicReview(token)
      .then((res) => {
        setReview(res.review);
        setError(null);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Review link invalid or revoked');
      })
      .finally(() => setLoading(false));
  }, [token]);

  const handleSubmitComment = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !authorName.trim() || !note.trim()) return;
    setPosting(true);
    try {
      const res = await api.postReviewComment(token, {
        authorName: authorName.trim(),
        frame: currentFrame,
        timecode: currentTimecode,
        note: note.trim(),
      });
      setReview((prev) => (prev ? { ...prev, comments: res.comments } : prev));
      setNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post review note');
    } finally {
      setPosting(false);
    }
  };

  const seekToFrame = (frame: number) => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = frame / fps;
    setCurrentSeconds(vid.currentTime);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0A0D14] text-slate-200 flex items-center justify-center">
        <p className="text-xs font-mono text-slate-400">Loading review session...</p>
      </div>
    );
  }

  if (error || !review) {
    return (
      <div className="min-h-screen bg-[#0A0D14] text-slate-200 flex flex-col items-center justify-center p-6 gap-4">
        <p className="text-base font-semibold text-rose-300">{error || 'Review session unavailable'}</p>
        <Link to="/" className="px-4 py-2 rounded-lg bg-sky-500 text-slate-950 text-xs font-semibold">
          Open AI Video Studio
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0A0D14] text-slate-100 flex flex-col">
      <header className="h-14 px-6 border-b border-white/10 bg-[#0D121D] flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-7 h-7 rounded-md bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center text-slate-950 shrink-0">
            <Film className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-slate-100 truncate">
              Review Room · {review.projectName}
            </h1>
          </div>
        </div>
        <Link
          to="/"
          className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 whitespace-nowrap"
        >
          AI Video Studio
        </Link>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto p-6 grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-3">
          <div className="rounded-xl bg-black border border-white/15 overflow-hidden aspect-video flex items-center justify-center">
            {review.mediaUrl ? (
              <video
                ref={videoRef}
                src={review.mediaUrl}
                controls
                onTimeUpdate={(e) => setCurrentSeconds(e.currentTarget.currentTime)}
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="text-center p-8 space-y-2">
                <p className="text-sm font-medium text-slate-300">No rendered MP4/WebM attached yet</p>
                <p className="text-xs text-slate-500">
                  Export a cut in AI Video Studio and regenerate the review link to screen it here.
                </p>
              </div>
            )}
          </div>
          <div className="flex items-center justify-between text-xs font-mono text-slate-400 tabular-nums px-1">
            <span>Playhead: {currentTimecode} · Frame {currentFrame}</span>
            <span>{review.comments.length} timecoded notes</span>
          </div>
        </div>

        <div className="lg:col-span-4 rounded-xl bg-[#101522] border border-white/10 p-4 flex flex-col justify-between gap-4">
          <div className="space-y-3 flex-1 min-h-0 flex flex-col">
            <div className="flex items-center gap-2 border-b border-white/10 pb-2.5">
              <MessageSquare className="w-4 h-4 text-sky-400" />
              <h2 className="text-sm font-semibold text-slate-100">Timecoded Feedback</h2>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 max-h-96 pr-1">
              {review.comments.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center">
                  Scrub the player to any frame and post your first review note below.
                </p>
              ) : (
                review.comments.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => seekToFrame(c.frame)}
                    className="w-full text-left p-3 rounded-lg bg-[#0A0D14] hover:border-sky-400/50 border border-white/10 space-y-1 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-200">{c.authorName}</span>
                      <span className="text-[11px] font-mono text-sky-400 tabular-nums flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {c.timecode}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">{c.note}</p>
                  </button>
                ))
              )}
            </div>
          </div>

          <form onSubmit={handleSubmitComment} className="space-y-2.5 pt-3 border-t border-white/10">
            <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
              <span>Stamping at</span>
              <span className="text-sky-300">{currentTimecode} (F{currentFrame})</span>
            </div>
            <input
              type="text"
              required
              value={authorName}
              onChange={(e) => setAuthorName(e.target.value)}
              placeholder="Your name or role (e.g. Creative Director)"
              className="w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
            />
            <textarea
              required
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Leave frame-specific feedback..."
              className="w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
            />
            <button
              type="submit"
              disabled={posting || !authorName.trim() || !note.trim()}
              className="w-full py-2 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{posting ? 'Posting...' : 'Post Timecoded Note'}</span>
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
