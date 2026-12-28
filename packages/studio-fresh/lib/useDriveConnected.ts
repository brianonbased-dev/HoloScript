/**
 * useDriveConnected: the small page Google sends the creator back to (/drive). It hands
 * Google's answer to the Studio page that asked, clears it from the address, and closes. It
 * keeps nothing and sends nothing to a server; the page that asked checks the answer is its own.
 */
import { useEffect, useState } from 'react';
import { DRIVE_CHANNEL } from './useDrive';

export function useDriveConnected() {
  const [message, setMessage] = useState('');
  useEffect(() => {
    const answer = location.hash;
    if (answer) {
      history.replaceState(null, '', '/drive');
      const channel = new BroadcastChannel(DRIVE_CHANNEL);
      channel.postMessage(answer);
      channel.close();
      close();
    }
    setMessage('You can close this window and go back to Studio.');
  }, []);
  return { message };
}
