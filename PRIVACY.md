# Guestlist privacy policy

Guestlist has no server. Nothing it reads, computes or stores ever leaves your browser, with one exception described
below: requests to YouTube itself, sent without your cookies.

Guestlist reads, hides and stores nothing on YouTube until you have chosen **Start filtering** on its first-run screen,
and it stops reading the moment you switch it off.

## What Guestlist reads

Only on `www.youtube.com` pages you visit, and only while filtering is on:

- for every video card: its title and channel name;
- for a video you open: its title, channel (name, id and handle), description, tags, YouTube category and hashtags.

With **Look closer when unsure** turned on (the default), and only when a decision is too close to call, it also
reads:

- the beginning of the transcript of the video you opened (about the first 1,800 characters);
- a channel's public upload feed (the titles of its latest videos), for a card in your feed or for the video you
  opened.

It never reads comments, and it never reads who wrote, liked or watched anything.

## What happens to it

Everything is processed on your device by a machine-learning model that ships inside the extension. The text is turned
into numbers (embeddings) and compared with the topics you typed. Guestlist does not build a profile of you, and no
person or service other than you ever sees any of it.

With **Suggest topics on the block screen** turned on (it is off by default), a video you opened that was hidden is
also compared, on your device, with the topics built into Guestlist (their names and related terms), to offer a few
you could add to your list. Nothing is added unless you tap it, and suggestions read and send nothing beyond what is
described here.

## Network requests

Guestlist never contacts any server other than YouTube, and never sends your topics, history or any other data
anywhere. There is no analytics, telemetry, account or remote code. Every request below goes to `www.youtube.com`,
**without your cookies**, with no account information and with only `https://www.youtube.com/` as the referrer:

- **The opened video's own page**, when the page has not exposed the video's details in time. This is part of checking
  a video you opened, so it does not depend on "Look closer"; it is never made for a video you did not open.
- **The start of a transcript**, only for a video you opened, and only with "Look closer" on.
- **A channel's public upload feed**, only with "Look closer" on, at most 30 per 10 minutes across all your tabs.

The lookups are rate limited, and they are switched off for an hour, in every tab, if YouTube answers that it is being
asked too often or redirects them. Turn "Look closer when unsure" off in Advanced settings and Guestlist makes only the
first kind of request.

## What is stored, and where

All in your browser profile:

- your topics, overrides and preferences, simple counters of how many videos were shown or hidden, and the timing
  data that keeps lookups within their limits (`chrome.storage.local`);
- embeddings of the text Guestlist has classified, so the same text is not processed twice (IndexedDB). Each entry is
  identified only by a hash of the text and carries the time it was written; there are no video ids or readable text.
  The cache keeps at most about 12,000 entries and can be cleared at any time from Advanced settings;
- a topic you are still typing, so that closing the popup does not lose it (`chrome.storage.session`: held in memory,
  never written to disk, gone when the browser closes);
- one flag in YouTube's own site storage (`focusfeed:active`), which only records that Guestlist was active the last
  time you used YouTube, so that the page can be hidden before it draws. It contains no topics or other data, and it
  tells YouTube nothing the extension's presence on the page does not already show;
- while a video is open, the start of its transcript, in memory only.

Everything except the YouTube flag is removed when you remove the extension. The flag is removed the next time you open
YouTube with Guestlist switched off; clearing YouTube's site data also removes it.

## Limited use

Guestlist's use of information received from YouTube pages adheres to the Chrome Web Store User Data Policy, including
the Limited Use requirements. The information is used only to decide which videos to show you, on your device. It is
not transferred, sold, used for advertising, or used for any purpose unrelated to that single feature.

## Contact

Questions about this policy: open an issue at <https://github.com/kanmingxu00/focusfeed/issues>.

Guestlist is an independent project, not affiliated with or endorsed by YouTube or Google.
