/**
 * Curated related terms for common topics.
 *
 * Short abstract topic names ("system design") sit far from concrete video
 * titles ("How Netflix handles millions of concurrent requests") in embedding
 * space. Concrete related terms give the classifier more anchors. The popup
 * shows them under the topic ("Also matches …"), so nothing is applied unseen.
 *
 * The names of an entry must be true synonyms: every name gets exactly these
 * terms. Neighbouring topics that the knowledge base knows precisely (biology
 * and chemistry, running and cycling, yoga and meditation) are deliberately not
 * grouped here, or blocking one would block the other.
 *
 * Terms should be specific to the topic (a term like "tutorial" would match
 * everything) and describe things that appear in video titles.
 */
export interface LexiconEntry {
  names: string[];
  terms: string[];
}

export const LEXICON: readonly LexiconEntry[] = [
  { names: ['system design', 'software architecture'], terms: ['scalability and high traffic', 'distributed systems', 'load balancing and caching', 'database scaling', 'microservices architecture', 'handling millions of requests'] },
  { names: ['distributed systems'], terms: ['consensus algorithms', 'replication and partitioning', 'message queues', 'fault tolerance', 'scaling backend services'] },
  { names: ['software engineering', 'programming', 'coding'], terms: ['programming languages', 'code review and refactoring', 'software testing', 'git and developer tools', 'algorithms and data structures', 'backend development'] },
  { names: ['web development', 'frontend development'], terms: ['JavaScript and TypeScript', 'React components', 'CSS layout', 'web performance', 'REST APIs', 'full stack apps'] },
  { names: ['machine learning', 'artificial intelligence', 'deep learning'], terms: ['neural networks', 'large language models', 'model training', 'transformers and attention', 'reinforcement learning', 'AI research papers'] },
  { names: ['data science', 'data analysis'], terms: ['statistics', 'pandas and SQL', 'data visualization', 'regression models', 'data pipelines'] },
  { names: ['cybersecurity', 'information security', 'hacking'], terms: ['penetration testing', 'malware analysis', 'network security', 'vulnerabilities and exploits', 'capture the flag'] },
  { names: ['devops', 'cloud computing'], terms: ['Kubernetes and Docker', 'CI/CD pipelines', 'AWS infrastructure', 'infrastructure as code', 'observability and monitoring'] },
  { names: ['game development'], terms: ['game engines', 'Unity and Unreal', 'game design', 'shaders and graphics programming', 'devlog'] },
  { names: ['mathematics', 'math'], terms: ['calculus', 'linear algebra', 'proofs and theorems', 'number theory', 'probability', 'geometry'] },
  { names: ['physics'], terms: ['quantum mechanics', 'relativity', 'classical mechanics', 'thermodynamics', 'particle physics', 'physics lecture'] },
  { names: ['astronomy', 'space', 'space exploration'], terms: ['planets and stars', 'telescopes', 'rocket launches', 'cosmology', 'NASA missions'] },
  { names: ['science'], terms: ['cells and genetics', 'evolution', 'chemical reactions', 'neuroscience', 'science experiments'] },
  { names: ['history'], terms: ['ancient civilizations', 'world wars', 'medieval history', 'historical documentary', 'empires and revolutions'] },
  { names: ['philosophy'], terms: ['ethics', 'stoicism', 'existentialism', 'philosophy of mind', 'political philosophy'] },
  { names: ['economics'], terms: ['macroeconomics', 'inflation and interest rates', 'markets and trade', 'economic policy', 'game theory'] },
  { names: ['personal finance', 'investing', 'personal finance and investing'], terms: ['index funds and ETFs', 'retirement accounts', 'budgeting and saving', 'stock market investing', 'mortgages and debt', 'compound interest'] },
  { names: ['entrepreneurship', 'startups', 'business'], terms: ['founders and startups', 'product market fit', 'fundraising and venture capital', 'marketing strategy', 'business case study'] },
  { names: ['language learning', 'learning languages'], terms: ['vocabulary and phrases', 'grammar lessons', 'pronunciation practice', 'listening comprehension', 'speaking practice'] },
  { names: ['piano performances', 'piano', 'classical piano'], terms: ['piano sonata', 'piano concerto', 'Chopin, Liszt and Rachmaninoff', 'piano recital', 'pianist live performance'] },
  { names: ['classical music'], terms: ['symphony orchestra', 'string quartet', 'opera', 'concerto', 'Bach, Mozart and Beethoven'] },
  { names: ['guitar', 'guitar lessons'], terms: ['guitar chords', 'fingerstyle', 'guitar solo lesson', 'guitar tabs', 'music theory for guitar'] },
  { names: ['music production', 'music theory'], terms: ['mixing and mastering', 'synthesizers', 'chord progressions', 'beat making', 'DAW workflow'] },
  { names: ['cooking', 'recipes', 'home cooking and recipes'], terms: ['easy dinner recipes', 'baking bread and pastry', 'cooking techniques', 'knife skills', 'meal prep'] },
  { names: ['fitness', 'strength training', 'working out'], terms: ['weightlifting', 'workout routine', 'bodyweight exercises', 'mobility and stretching', 'muscle building'] },
  { names: ['running'], terms: ['marathon training', 'running form', 'trail running', 'race report', '5k and 10k training'] },
  { names: ['meditation', 'mindfulness'], terms: ['guided meditation', 'breathing exercises', 'mindfulness practice', 'stress relief practice'] },
  { names: ['basketball'], terms: ['NBA highlights', 'basketball drills', 'jump shot and dribbling', 'playoff games', 'basketball film study'] },
  { names: ['soccer', 'football'], terms: ['match highlights', 'Premier League and Champions League', 'tactical analysis', 'goals and skills'] },
  { names: ['chess'], terms: ['chess openings', 'grandmaster games', 'endgames', 'chess tactics', 'tournament analysis'] },
  { names: ['woodworking'], terms: ['furniture building', 'hand tools and joinery', 'table saw and router', 'wood turning', 'workshop projects'] },
  { names: ['DIY', 'home improvement'], terms: ['home renovation', 'repairs and tools', 'plumbing and electrical', 'painting and flooring'] },
  { names: ['electronics', 'maker projects'], terms: ['Arduino and Raspberry Pi', 'circuit design', 'soldering', 'microcontrollers', '3D printing'] },
  { names: ['photography'], terms: ['camera settings', 'composition', 'lenses', 'photo editing', 'portrait and landscape photography'] },
  { names: ['filmmaking', 'video editing'], terms: ['cinematography', 'color grading', 'editing workflow', 'camera movement', 'visual effects'] },
  { names: ['painting', 'art'], terms: ['digital painting', 'watercolor', 'oil painting', 'art fundamentals', 'sketching'] },
  { names: ['design', 'UI design', 'UX design', 'graphic design'], terms: ['typography', 'user interface design', 'design systems', 'Figma', 'user research'] },
  { names: ['writing', 'creative writing'], terms: ['storytelling', 'novel writing', 'editing prose', 'worldbuilding', 'screenwriting'] },
  { names: ['productivity', 'studying'], terms: ['study techniques', 'note taking', 'time management', 'focus and deep work', 'habit building'] },
  { names: ['psychology'], terms: ['cognitive biases', 'human behavior', 'mental health', 'personality', 'psychology research'] },
  { names: ['medicine', 'health'], terms: ['human anatomy', 'nutrition science', 'sleep and health', 'medical explanation', 'disease and treatment'] },
  { names: ['gardening'], terms: ['vegetable garden', 'planting and pruning', 'soil and compost', 'houseplants'] },
];
