'use client';

import Script from 'next/script';

/**
 * OpenAI Ads pixel (oaiq) — base code, site-wide.
 *
 * Pixel ID defaults to the account's pixel; override with
 * `NEXT_PUBLIC_OPENAI_PIXEL_ID` (set it to an empty string to disable).
 * `debug` is on only outside production so test traffic doesn't log noise
 * in real visitors' consoles.
 */
export const OPENAI_PIXEL_ID = process.env.NEXT_PUBLIC_OPENAI_PIXEL_ID ?? 'WjWX5TuwMx6tjpHA1NLq2Q';

/**
 * Fire the OpenAI Ads "registration_completed" conversion (safe no-op if the
 * pixel isn't loaded). Call once per successful lead-form submission — not on
 * the ThankYouPage, which apply-now redirects to (that would count twice).
 */
export function trackOpenAIRegistration() {
  const oaiq = typeof window !== 'undefined' ? (window as unknown as { oaiq?: (...a: unknown[]) => void }).oaiq : undefined;
  if (!oaiq) return;
  oaiq('measure', 'registration_completed', { type: 'customer_action' });
}

export default function OpenAIPixel() {
  if (!OPENAI_PIXEL_ID) return null;
  const debug = process.env.NODE_ENV !== 'production';

  return (
    <Script id="openai-pixel" strategy="afterInteractive">
      {`!function(w,d,s,u){if(w.oaiq)return;var q=function(){q.q.push(arguments)};q.q=[];w.oaiq=q;var j=d.createElement(s);j.async=1;j.src=u;var f=d.getElementsByTagName(s)[0];f.parentNode.insertBefore(j,f);}(window,document,"script","https://bzrcdn.openai.com/sdk/oaiq.min.js");oaiq("init",{pixelId:"${OPENAI_PIXEL_ID}",debug:${debug}});`}
    </Script>
  );
}
