# Guestlist privacy policy

Guestlist has no server. What it reads, computes and stores stays in your browser, with one exception described below:
requests to YouTube itself, sent without your cookies.

Until you have chosen **Start filtering** on its first-run screen, and whenever it is switched off, Guestlist reads none
of the content of YouTube's pages, hides nothing there, asks YouTube for nothing and stores nothing about it. Its script
only notices, in memory, when the page address changes.

## What Guestlist reads

Only on `www.youtube.com` pages you visit, and only while filtering is on:

- the address of the page, to know which video is open; no list of the pages or videos you open is kept;
- for every video card, including those on your own YouTube history page: its title, the video it links to, and its
  channel's name and handle or id;
- for a video you open, or a channel trailer that starts by itself: its title, channel (name, id and handle),
  description, tags, YouTube category and hashtags;
- the site version, language and region the YouTube page is set to, which go back to YouTube with a transcript request.

With **Look closer when unsure** turned on (the default), and only when a decision is too close to call, it also
reads:

- the beginning of the transcript of the video you opened (about the first 1,800 characters);
- a channel's public upload feed (the titles of its latest videos), for a card in your feed or for the video you
  opened.

It never reads comments, and it never reads who commented on, liked or watched a video.

## What happens to it

Everything is processed on your device by a machine-learning model that ships inside the extension. The text is turned
into numbers (embeddings) and compared with the topics you typed. Guestlist does not build a profile of you, and none
of it reaches the developer. The only thing that leaves your browser is the requests to YouTube listed below, which name
the video or channel they are about.

With **Suggest topics on the block screen** turned on (it is off by default), a video you opened that was hidden is
also compared, on your device, with the topics built into Guestlist (their names and related terms), to offer a few
you could add to your list. Nothing is added unless you tap it, and suggestions read and send nothing beyond what is
described here.

With **Debug mode** turned on (it is off by default), each video's score and closest topic are written onto the YouTube
page, where YouTube's own scripts could read them.

## Network requests

Guestlist never contacts any server other than YouTube, and never sends your topics, settings or counters anywhere.
There is no analytics, telemetry, account or remote code. Every request below goes to `www.youtube.com`, **without your
cookies**, with no account information and with only `https://www.youtube.com/` as the referrer. Like any web request it
comes from your IP address and browser, and it names the video or channel it is about: a video you opened, its channel,
or the channel of a card on the page. A transcript request also states the site version, language and region:

- **The opened video's own page**, when the page has not exposed the video's details in time. This is part of checking
  a video you opened, so it does not depend on "Look closer"; it is never made for a video you did not open.
- **The start of a transcript**, only for a video you opened, and only with "Look closer" on.
- **A channel's public upload feed**, only with "Look closer" on, at most 30 per 10 minutes across all your tabs.

The transcript and channel lookups are rate limited, and they are switched off for an hour, in every tab, if YouTube
answers that it is being asked too often or redirects three of them in a row. Turn "Look closer when unsure" off in
Advanced settings and Guestlist makes only the first kind of request.

## What is stored, and where

All in your browser profile:

- your topics and preferences; the videos and channels you chose to always allow or block (a video's id and title; a
  channel's name, handle and id); how many videos were shown and hidden, in total and per day for the last 30 days; and
  the timing data that keeps lookups within their limits (`chrome.storage.local`);
- embeddings of the text Guestlist has classified, so the same text is not processed twice (IndexedDB). Each entry is
  identified only by a hash of the text and carries the time it was written; there are no video ids or readable text.
  The cache keeps at most about 12,000 entries and can be cleared at any time from Advanced settings;
- a topic you are still typing (`chrome.storage.session`: held in memory, not written to disk). If you close the popup
  before finishing it, it is normally added to your topic list and stored like your other topics, so that it is not lost;
- one flag in YouTube's own site storage (`focusfeed:active`), which only records that Guestlist was active the last
  time you used YouTube, so that the page can be hidden before it draws. It contains no topics or other data, and it
  tells YouTube nothing the extension's presence on the page does not already show;
- the start of the last transcript Guestlist asked for, and the upload lists of the channels it looked up, as text in the
  memory of that YouTube tab only, until the tab is closed or reloaded. The numbers computed from them are in the cache
  described above.

Everything except the YouTube flag is removed when you remove the extension. The flag is removed the next time you open
YouTube with Guestlist switched off; clearing YouTube's site data also removes it. If it is still there when you install
Guestlist again, the first YouTube page you open is hidden for a moment before you have started filtering; nothing is
read from that page or requested.

## Limited use

Guestlist's use of information received from YouTube pages adheres to the Chrome Web Store User Data Policy, including
the Limited Use requirements. The information is used only to decide which videos to show you, on your device. It is
not sold, used for advertising, or used for any purpose unrelated to that single feature, and none of it is transferred
to anyone, apart from what the requests to YouTube described above contain.

## Contact

Questions about this policy: open an issue at <https://github.com/kanmingxu00/focusfeed/issues>.

Guestlist is an independent project, not affiliated with or endorsed by YouTube or Google.
