/**
 * A small, deliberately broad sample of "YouTube at large" titles.
 *
 * Raw cosine similarity is not comparable across topics: a concrete topic such
 * as "piano performances" produces much higher similarities than an abstract
 * one such as "system design". To put every topic on the same scale we measure
 * how each topic scores against this background sample and express a video's
 * similarity as a distance from that background (see `scoring.ts` and `topic-model.ts`).
 *
 * The exact titles do not matter much — breadth does. They are embedded once
 * and cached like any other text.
 */
export const REFERENCE_CORPUS: readonly string[] = [
  // gaming
  'I beat the hardest boss without taking damage',
  'Ranking every Mario game from worst to best',
  'Fortnite season finale live event reaction',
  '100 days in hardcore survival mode',
  'Speedrunner breaks world record by one second',
  'The best budget gaming PC build this year',
  'Why this open world game flopped',
  // vlogs & lifestyle
  'A realistic day in my life as a college student',
  'We bought an abandoned house in the countryside',
  'Moving to a new city alone: what nobody tells you',
  'Our wedding day vlog',
  'What I eat in a day to stay healthy',
  'Huge clothing haul and try on',
  'Minimalist apartment tour',
  // challenge / entertainment
  'Last person to leave the circle wins $100,000',
  'I survived 7 days on a deserted island',
  'We tested viral life hacks so you do not have to',
  'Giving strangers a thousand dollars if they answer correctly',
  'Extreme hide and seek in an abandoned mall',
  // sports
  'Champions League final extended highlights',
  'Greatest comebacks in NFL history',
  'Post game press conference after the playoff loss',
  'Top 10 knockouts of the year',
  'F1 race highlights: chaos in the rain',
  'How a tennis prodigy trains every day',
  'Skateboarding fails and wins compilation',
  // music
  'Official music video',
  'Lofi hip hop beats to relax and study to',
  'Full live concert at the stadium',
  'Top 40 pop hits playlist',
  'Reacting to the new rap album for the first time',
  'Acoustic guitar cover of a classic rock song',
  'How this producer made a hit beat in ten minutes',
  'Best of 80s rock ballads',
  // food
  'Gordon Ramsay style perfect scrambled eggs',
  'Street food tour in Bangkok',
  'I tried the spiciest noodles in the world',
  'Easy 15 minute weeknight dinner recipes',
  'Baking sourdough bread for beginners',
  'Rating every fast food burger',
  // beauty & fashion
  'Everyday makeup routine for beginners',
  'Hair transformation: from brunette to platinum blonde',
  'Skincare routine that cleared my acne',
  'Fall fashion trends you need to know',
  // news & politics
  'Breaking news: election results live coverage',
  'President gives speech on the economy',
  'What is happening at the border explained',
  'Debate night highlights and analysis',
  'Evening news headlines',
  // comedy
  'Stand up comedy special: full show',
  'Try not to laugh challenge',
  'Late night show monologue',
  'Sketch comedy: when your boss emails you on Friday',
  'Funniest moments from the podcast this month',
  // consumer tech
  'New smartphone review: is it worth the upgrade?',
  'Unboxing the latest wireless headphones',
  'Laptop buying guide for students',
  'Smart home gadgets that are actually useful',
  'This foldable phone surprised me',
  // cars
  'Supercar drag race: electric versus petrol',
  'Restoring a rusty classic car in a barn',
  'Is this the best affordable electric car?',
  'Off-road truck build walkaround',
  // travel
  'Flying first class on the world’s longest flight',
  '48 hours in Tokyo travel guide',
  'Backpacking through South America on a budget',
  'Living in a van for a year',
  'The most beautiful hiking trail in the Alps',
  // finance & business
  'How to invest your first thousand dollars',
  'Why the stock market is falling today',
  'Passive income ideas that actually work',
  'How this founder built a billion dollar startup',
  'Real estate investing for beginners',
  'Crypto prices crash: what happens next',
  // fitness & health
  '30 minute fat burning cardio workout',
  'What happens to your body when you stop eating sugar',
  'Beginner yoga flow for flexibility',
  'How I lost 50 pounds in six months',
  'Doctor reacts to medical drama scenes',
  // DIY & home
  'Building a wooden desk from scratch',
  'Bathroom renovation on a budget',
  'How to fix a leaking tap yourself',
  'Satisfying pressure washing compilation',
  'Gardening tips for growing tomatoes',
  // science & education
  'What would happen if the moon disappeared?',
  'The physics of black holes explained',
  'Why do we dream? The science of sleep',
  'A brief history of ancient Egypt',
  'How vaccines train your immune system',
  'The math trick schools never teach',
  'How bridges are engineered to survive earthquakes',
  'World War II in under an hour',
  // technology & programming
  'Learn Python in one hour: full beginner course',
  'I built an app in a weekend and here is what happened',
  'How the internet actually works',
  'Is AI going to take programming jobs?',
  'Linux desktop setup tour',
  // languages & learning
  'Learn French while you sleep',
  'English pronunciation mistakes to avoid',
  'How I learned Japanese in a year',
  'Study with me: 2 hour focus session',
  // film & TV
  'Movie trailer: official teaser',
  'Ending explained: what the finale really means',
  'Everything wrong with this blockbuster in 15 minutes',
  'Best anime fights of all time',
  'Behind the scenes of the new series',
  'Celebrity interview on the red carpet',
  // kids & family
  'Nursery rhymes and kids songs',
  'Opening a giant surprise toy box',
  'Bedtime stories for children',
  // animals
  'Dog reunites with owner after two years',
  'Funny cats being cats compilation',
  'Wildlife documentary: lions of the savannah',
  // misc
  'ASMR whispering and tapping for sleep',
  'True crime: the case that shocked a small town',
  'Three hour podcast episode with a famous guest',
  'Oddly satisfying videos to watch before bed',
  'Storytime: the worst date I have ever been on',
  'Drama explained: why everyone is angry at this creator',
  'Meditation music for deep sleep',
  'Chess grandmaster plays speed chess in the park',
  'How to draw realistic portraits with pencil',
  'Photography tips for stunning landscape photos',
];
