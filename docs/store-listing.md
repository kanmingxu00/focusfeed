# Store listing: what to paste, tab by tab

Everything the [developer dashboard](https://chrome.google.com/webstore/devconsole) asks for, in its order. The name
and the short summary come from the package and cannot be typed there. The pictures named below are in `docs/store` in
the repository, the icon in `public/icon`. Background and policy notes: [chrome-web-store.md](chrome-web-store.md).

## Account page (once)

| Field | Value |
| --- | --- |
| Publisher name (required) | The name people see as the maker |
| Contact email (required) | Add it, then open the link Google sends there. It is shown on the store page |
| Trader declaration | Your own declaration. Non-trader: you publish this outside any trade, business or profession |
| Address | Leave empty; needed only for items that sell something |
| Notifications | Turn on the mail for published items; by default Google only writes when something is wrong |

The Google account also needs 2-Step Verification before anything can be published.

## Package

`npm run zip` writes `.output/guestlist-<version>-chrome.zip`. The first time: **Add new item** → choose the zip.
After that: open the item → **Package** → **Upload new package**; each upload needs a higher `version` in
`package.json` than the one before. While an item is pending review, cancel that first: **⋮** on its Store listing
page → **Cancel review**.

## Store listing tab

**Description**

```text
A topic filter for YouTube™: it hides the videos that don't fit the topics you choose.

List the topics you want to see and the ones you never want to see. What doesn't fit is hidden on the home page, in search, in the sidebar, in subscriptions, on channel pages and on the history page. If you open a video that doesn't fit, a block screen holds it.

WHAT YOU GET
• Show me: type topics such as "system design, piano performances". Only videos about them are shown.
• Never show me: type topics such as "crypto". Videos about them are hidden, unless one of your "Show me" topics is a closer match. With only this list, everything else stays visible.
• Matching by meaning, not keywords: "system design" also finds a talk on load balancing.
• A block screen that lets you allow that one video, or its whole channel, with one tap.
• Optional extras under Advanced settings: hide Shorts, choose how strict it is, try out a title, get topic suggestions on the block screen.

PRIVATE BY DESIGN
An AI model inside the extension does the matching on your device. There is no account, no server and no tracking.

WHAT IT READS, AND WHEN
Nothing on the page until you have read the first-run screen and pressed "Start filtering". After that, only on www.youtube.com and only while the extension is switched on:
• the address of the page, and the titles, links and channel names of the videos on it;
• for a video you open, or a channel trailer that starts by itself, also its description, tags, hashtags and category. If the page doesn't supply those of a video you open in time, that video's own page is requested from the site, without your cookies;
• for close calls, the start of that video's transcript or a channel's public list of uploads, requested the same way. You can switch these close-call requests off.
It uses this only to decide what to show you. Your topics and settings, the videos and channels you allow or block, daily counts of shown and hidden videos, the times of recent requests and a cache of numbers computed from video text and your topics stay in your browser. One on/off flag is kept in the site's own storage. Nothing is sent to the developer or to anyone other than YouTube, and those requests name a video or a channel, never your topics or settings.

PERMISSIONS
Access to the site, to read the page and hide videos. Storage, to keep what is listed above. Offscreen, to run the model in the background.

GOOD TO KNOW
• If the site was already open when you installed this, reload that tab once.
• It works best with topics and videos in English.
• It judges by text, so it makes mistakes: expect it to hide some videos you wanted and to let a few others through.
• With a "Show me" list it also hides cards that are not videos, such as posts and games, the large rotating banner on pages such as Gaming and Music, and the suggestions the player shows at the end. After about 30 hidden items in a row it stops loading more until you press "Keep looking".
• If nothing on a page fits your topics, that page stays empty. The switch in the popup brings everything back.
• Playlists you open are not filtered, but what you play from them is checked.
• It is not an ad blocker: ads and sponsored results stay.

Free and open source: https://github.com/kanmingxu00/focusfeed

An independent project, not affiliated with or endorsed by YouTube or Google. YouTube is a trademark of Google LLC. Use of this trademark is subject to Google Permissions.
```

| Field | Value |
| --- | --- |
| Category | Workflow & Planning (under Productivity) |
| Language | English |
| Store icon | `public/icon/128.png` |
| Screenshots, in this order | `screenshot-1-topics.png`, `screenshot-2-block-screen.png`, `screenshot-3-meaning.png`, `screenshot-4-private.png` |
| Small promo tile | `tile-440x280.png` |
| Marquee promo tile, promo video | Leave empty |
| Official URL | None |
| Homepage URL | `https://github.com/kanmingxu00/focusfeed` |
| Support URL | `https://github.com/kanmingxu00/focusfeed/issues` |
| Mature content | Off |

## Privacy tab

**Single purpose description**

```text
Filters YouTube by topic. The user lists topics they want to see and topics they never want to see. The extension hides the videos that do not fit those lists and, when the user opens one, holds it behind a block screen. An optional setting hides all Shorts.
```

**storage justification**

```text
Keeps the user's topic lists, always-allow and always-block choices (with the video titles and channel names they refer to), preferences, daily counts of shown and hidden videos, and the times of recent lookups (for rate limiting) in the browser (chrome.storage.local). While a topic is being typed, its text is held in chrome.storage.session, so that it can still be added to the list if the popup closes first. Nothing is synced or sent anywhere.
```

**offscreen justification**

```text
Runs the text-matching model that is bundled in the package. The offscreen document (reason: WORKERS) hosts a Web Worker, which a Manifest V3 service worker cannot create itself. It has no interface and loads only files from the package.
```

**Host permission justification** (the content scripts on `www.youtube.com`)

```text
Filtering YouTube is the extension's only feature. Its content scripts run on www.youtube.com and nowhere else. They read the page address (to know which video is open), the titles, links and channel names of the videos on the page and, for a video the user opens or a channel trailer that starts by itself, its description, tags, hashtags and category, and they hide or hold the videos that do not fit the user's topic lists. If the page does not supply the opened video's details in time, they request that video's own page from www.youtube.com without cookies. When a decision is close they request the opened video's transcript or a channel's public feed the same way; the user can switch these close-call requests off. One on/off flag is kept in the site's local storage so that the page can be hidden before it is first drawn.
```

| Field | Value |
| --- | --- |
| Remote code | No, I am not using remote code |
| Data usage | Tick only **Website content** |
| Certifications | Tick all three |
| Privacy policy URL | `https://github.com/kanmingxu00/focusfeed/blob/main/PRIVACY.md` |

## Distribution tab

| Field | Value |
| --- | --- |
| Payments | Free, no in-app purchases |
| Visibility | **Unlisted**: anyone with the link can install it. **Public**: it also shows up in the store's search. Same review either way |
| Regions | All regions |

## Test instructions tab (optional)

```text
No account needed. Signed out, YouTube's own home page is empty.
1. Click the extension's icon, then "Start filtering".
2. Under "Show me", type piano performances and press Enter.
3. In a new tab, open www.youtube.com and search: piano concerto. Matching videos stay. The first check takes a few seconds while the bundled model loads.
4. Search: cat videos. They are hidden; "Sponsored" results stay.
5. Open https://www.youtube.com/watch?v=jNQXAC9IVRw (no match): the block screen appears.
```

## Submit

1. Open the homepage, support and privacy policy links in a private window: they must work for someone who is not signed
   in, and the privacy policy must be the current one.
2. **Submit for review**. Leave the automatic publishing box ticked, or untick it to publish by hand: you then have 30
   days after approval before the item turns back into a draft.
