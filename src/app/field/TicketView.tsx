import { useState } from 'react';
import { ticketToText } from '../../engine';
import type { Ticket } from '../../types';

export interface TicketViewProps {
  ticket: Ticket;
  canonicalSymptom?: string;
  onUpdateWard: (ward: string) => void;
  onNewCase: () => void;
}

export function TicketView({
  ticket,
  canonicalSymptom,
  onUpdateWard,
  onNewCase,
}: TicketViewProps) {
  const [copied, setCopied] = useState(false);

  const plainText = ticketToText(ticket);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(plainText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback textarea copy
      const el = document.createElement('textarea');
      el.value = plainText;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `BMMP Ticket ${ticket.ticket_id}`,
          text: plainText,
        });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    await handleCopy();
  };

  const handleDownload = () => {
    const blob = new Blob([plainText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${ticket.ticket_id}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="rounded-2xl bg-white border-2 border-slate-300 shadow-sm p-4 space-y-4"
      data-testid="ticket-view"
    >
      <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">BMMP Maintenance Ticket</h2>
          <p className="text-[16px] font-mono text-teal-700 font-semibold">{ticket.ticket_id}</p>
        </div>
        <span
          className={`px-3 py-1 rounded-full text-[16px] font-semibold ${
            ticket.reason === 'NO_VERIFIED_GUIDE'
              ? 'bg-amber-100 text-amber-900 border border-amber-300'
              : 'bg-red-100 text-red-900 border border-red-300'
          }`}
        >
          {ticket.reason}
        </span>
      </div>

      <dl className="space-y-3 text-[16px]">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <dt className="font-semibold text-slate-600">Date/Time</dt>
            <dd className="text-slate-900">{new Date(ticket.created_at).toLocaleString()}</dd>
          </div>
          <div>
            <dt className="font-semibold text-slate-600">Device ID</dt>
            <dd className="text-slate-900 font-mono font-semibold">{ticket.device_id}</dd>
          </div>
        </div>

        <div>
          <label className="block font-semibold text-slate-600 mb-1" htmlFor="ticket-ward-input">
            Ward
          </label>
          <input
            id="ticket-ward-input"
            type="text"
            value={ticket.ward ?? ''}
            onChange={(e) => onUpdateWard(e.target.value)}
            placeholder="e.g. Ward 2"
            className="w-full min-h-[48px] rounded-xl border border-slate-300 px-3 py-2 text-[18px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>

        <div>
          <dt className="font-semibold text-slate-600">Symptom (Original)</dt>
          <dd className="text-slate-900 bg-slate-50 rounded-lg p-2.5 border border-slate-200">
            {ticket.symptom}
          </dd>
          {canonicalSymptom && (
            <dd className="text-slate-700 mt-1 text-[16px]">
              <span className="font-semibold">Canonical:</span> {canonicalSymptom}
            </dd>
          )}
        </div>

        <div>
          <dt className="font-semibold text-slate-600">Checks Ruled Out</dt>
          {ticket.checks_ruled_out.length === 0 ? (
            <dd className="text-slate-500">None</dd>
          ) : (
            <ul className="list-disc list-inside space-y-1 text-slate-900">
              {ticket.checks_ruled_out.map((chk) => (
                <li key={chk}>{chk}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <dt className="font-semibold text-slate-600">Suspected Spare Part</dt>
            <dd
              className="text-slate-900 font-bold"
              data-testid="ticket-suspected-part"
            >
              {ticket.suspected_part ?? 'None identified'}
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-slate-600">Reporter Language</dt>
            <dd className="text-slate-900 uppercase font-mono">{ticket.reporter_lang}</dd>
          </div>
        </div>
      </dl>

      <div className="grid grid-cols-2 gap-2 pt-2">
        <button
          type="button"
          onClick={handleCopy}
          className="min-h-[56px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-semibold px-3 py-2 text-slate-900"
        >
          {copied ? 'Copied!' : 'Copy text'}
        </button>
        <button
          type="button"
          onClick={handleShare}
          className="min-h-[56px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-semibold px-3 py-2 text-slate-900"
        >
          Share
        </button>
        <button
          type="button"
          onClick={handleDownload}
          className="min-h-[56px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-semibold px-3 py-2 text-slate-900"
        >
          Download .txt
        </button>
        <button
          type="button"
          onClick={onNewCase}
          className="min-h-[56px] rounded-xl bg-teal-600 hover:bg-teal-700 font-semibold px-3 py-2 text-white"
        >
          New case
        </button>
      </div>
    </div>
  );
}
