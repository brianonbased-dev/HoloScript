/**
 * NoIndex: tells search engines not to list the page it is on (holo/share.holo). It draws
 * nothing: it puts one tag in the page's head, where the server's answer carries it too.
 */
import { createElement } from 'react';
import Head from 'next/head';

export function NoIndex() {
  return createElement(Head, null, createElement('meta', { name: 'robots', content: 'noindex' }));
}
