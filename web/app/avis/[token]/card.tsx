"use client";

import { useState } from "react";
import { answerReview } from "../../actions";

export function ReviewCard({ token, clip }: { token: string; clip: { id: string; title: string; review: string | null; note: string } }) {
  const [review, setReview] = useState(clip.review);
  const [note, setNote] = useState(clip.note);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function answer(approved: boolean) {
    setPending(true);
    const r = await answerReview({ token, clipId: clip.id, approved, note });
    if (r.error) setError(r.error);
    else {
      setError("");
      setReview(approved ? "approved" : "rejected");
    }
    setPending(false);
  }

  return (
    <li className="glass space-y-3 p-4">
      <video className="aspect-[9/16] w-full rounded-xl bg-black object-contain" src={`/api/avis/${token}/${clip.id}`} controls preload="metadata" playsInline />
      <p className="font-medium">{clip.title}</p>
      <textarea
        aria-label={`Commentaire sur « ${clip.title} »`}
        className="input"
        rows={2}
        maxLength={500}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Commentaire (facultatif)"
      />
      <div className="flex gap-2">
        <button type="button" className={review === "approved" ? "btn flex-1" : "btn-ghost flex-1"} disabled={pending} onClick={() => answer(true)}>
          ✓ Approuver
        </button>
        <button type="button" className={review === "rejected" ? "btn flex-1 !bg-red-600 !bg-none" : "btn-ghost flex-1"} disabled={pending} onClick={() => answer(false)}>
          ✕ Refuser
        </button>
      </div>
      <p role="status" className={`text-sm ${error ? "text-red-600" : review === "approved" ? "text-emerald-600" : review === "rejected" ? "text-red-600" : "text-slate-500"}`}>
        {error || (review === "approved" ? "Approuvée." : review === "rejected" ? "Refusée." : "En attente de ton avis.")}
      </p>
    </li>
  );
}
