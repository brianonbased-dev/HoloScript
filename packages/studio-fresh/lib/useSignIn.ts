/**
 * useSignIn: the one piece of logic behind the sign-in screen (holo/signin.holo).
 *
 * It asks the server whether sign-in is on. While it is off, the screen says so in
 * plain words and shows no button. While it is on, the button takes the visitor to
 * GitHub.
 *
 * The notes about share links show only on a server where sharing is on, with the number of
 * backup days that server gives.
 */
import { useCallback, useEffect, useState } from 'react';
import { signIn } from 'next-auth/react';
import { DELETING_NOTE, withDays } from './shareNote';

export type SignInStatus = 'checking' | 'ready' | 'off' | 'going' | 'error';

export const MSG_CHECKING = 'Checking whether sign-in is open…';
export const MSG_OFF = 'Sign-in is switched off on this server.';
export const MSG_GOING = 'Taking you to GitHub…';
export const MSG_ERROR = "Couldn't reach GitHub sign-in. Please try again.";
export const MSG_OFFLINE = "Studio can't reach its server right now.";

export function useSignIn() {
  const [status, setStatus] = useState<SignInStatus>('checking');
  const [message, setMessage] = useState(MSG_CHECKING);
  const [deletingNote, setDeletingNote] = useState('');
  const [drive, setDrive] = useState('');

  useEffect(() => {
    let live = true;
    fetch('/api/auth/providers')
      .then((res) => {
        if (!live) return;
        if (res.ok) {
          setStatus('ready');
          setMessage('');
        } else {
          setStatus('off');
          setMessage(MSG_OFF);
        }
      })
      .catch(() => {
        if (!live) return;
        setStatus('off');
        setMessage(MSG_OFFLINE);
      });
    fetch('/api/share', { cache: 'no-store' })
      .then((res) => res.json())
      .then((body: { backupDays?: unknown }) => {
        if (live) setDeletingNote(withDays(DELETING_NOTE, body.backupDays));
      })
      .catch(() => undefined);
    fetch('/api/drive', { cache: 'no-store' })
      .then((res) => res.json())
      .then((body: { on?: unknown }) => {
        if (live) setDrive(body.on === true ? 'yes' : '');
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const signInWithGitHub = useCallback(() => {
    if (status !== 'ready') return;
    setStatus('going');
    setMessage(MSG_GOING);
    signIn('github', { callbackUrl: '/' }).catch(() => {
      setStatus('error');
      setMessage(MSG_ERROR);
    });
  }, [status]);

  return { status, message, sharing: deletingNote ? 'yes' : '', deletingNote, drive, signInWithGitHub };
}
