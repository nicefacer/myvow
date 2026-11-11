/**
 * The body of every sample article on /blog.
 *
 * src/lib/blog-directory.ts holds the card metadata (title, slug, excerpt,
 * image, category); this module holds what a reader actually came for. They
 * are separate files because the bodies are long and the directory is read by
 * the homepage band, where a body is never needed.
 *
 * Each body is written for two readers at once:
 *
 * 1. A person in the middle of a hard season, who needs the answer in the
 *    first paragraph and not after a six-hundred-word windup.
 * 2. A search engine or an answer engine (Google AI Overviews, ChatGPT,
 *    Perplexity, Claude), which cites a page when the page states a claim
 *    plainly, in one place, with a heading that matches the question asked.
 *
 * So every entry carries the same shape:
 *
 * - `answer`   a 40-60 word direct answer, rendered as the first block on the
 *              page and reused as the `description` in the article's
 *              structured data. This is the block an answer engine lifts.
 * - `html`     the body: h2/h3, p, ul/ol, blockquote only. No scripts, no
 *              inline styles, no classes -- the prose styling comes from the
 *              page's `prose` wrapper, so an edit here cannot break layout.
 * - `faqs`     three questions in the words a reader would type, each
 *              answered in one self-contained paragraph. Rendered on the page
 *              AND emitted as FAQPage structured data (see blog-seo.ts).
 *
 * Editorial rules, learned the hard way:
 *
 * - Scripture is quoted exactly, from the King James Version (public domain),
 *   and labelled. A paraphrase says it is a paraphrase.
 * - No invented statistics. Where research is cited it is named, and its
 *   limits are stated in the same sentence rather than in a footnote nobody
 *   reads.
 * - Anything touching violence says the safety line plainly instead of
 *   burying it, and never implies that a covenant obliges someone to stay in
 *   danger.
 * - Nothing here is clinical advice, and nothing pretends to be.
 */

export interface ArticleFaq {
  question: string
  answer: string
}

export interface ArticleBody {
  /** <= 160 characters. The meta description and the OG/Twitter description. */
  metaDescription: string
  /** The phrase this page is written to answer. One per article. */
  focusKeyword: string
  /** 40-60 words, stated plainly. Rendered first; reused as schema description. */
  answer: string
  /** Body HTML. Headings start at h2 -- the h1 is the post title. */
  html: string
  faqs: ArticleFaq[]
}

/** The safety line. One wording, used wherever it is needed. */
const SAFETY_NOTE = `<p><strong>If you are in danger, this article is not the right help.</strong> Call your local emergency number. In the United States, the National Domestic Violence Hotline is 1-800-799-7233, or text START to 88788. Getting somewhere safe is not a failure of your covenant, and no reading of marriage requires you to stay where you are being harmed.</p>`

export const ARTICLE_BODIES: Record<string, ArticleBody> = {
  'staying-is-not-settling': {
    metaDescription:
      'Staying in a hard marriage and settling for one are not the same decision. Three questions that tell you which one you are making right now.',
    focusKeyword: 'staying in a marriage vs settling',
    answer:
      'Staying is a decision you keep making toward something you can name. Settling is a decision you stopped making and now call peace. The difference is not how much it hurts — both hurt. The difference is whether you can say what you are building, what you have asked for out loud, and what you will do if nothing changes.',
    html: `
<h2>The difference is a decision, not a feeling</h2>
<p>Two women can describe the same marriage in the same words and be in completely different places. One is exhausted because she is carrying something heavy on purpose. The other is exhausted because she has stopped putting it down and stopped asking anyone to help her lift it. From the outside, both look like a woman who stays.</p>
<p>Settling is not a character flaw. It is usually what is left after hope has been disappointed enough times that asking again feels more dangerous than going quiet. But a quiet marriage is not a restored one, and a decade of quiet is not patience. It is an arrangement.</p>

<h2>Three questions that tell you which one you are</h2>
<ol>
<li><strong>Can you name what you are staying for?</strong> Not who — what. "My children" is a reason to be careful; it is not a picture of a marriage. If you can describe the marriage you are working toward in two sentences, you are staying. If the only sentence you have is "this is just how it is," that is settling.</li>
<li><strong>Have you asked out loud, in plain words, in the last ninety days?</strong> Not hinted. Not cried in the bathroom. Asked: this is what I need, and this is what it is costing me that I do not have it. Settling is almost always silent, because silence cannot be refused.</li>
<li><strong>Do you know what you will do if nothing changes in six months?</strong> A woman who is staying has an answer, even if the answer is "I will ask again, and I will bring someone else into the room." A woman who is settling has no answer, because the question has been removed from the table.</li>
</ol>

<h2>What staying actually looks like</h2>
<ul>
<li>You have said the hard sentence to his face at least once this year.</li>
<li>You have a date on the calendar with a counselor, a pastor, or a mentor couple — or a concrete reason why not.</li>
<li>You are still doing one thing to tend your own faith that does not depend on his participation.</li>
<li>You can tell the difference between a bad week and a pattern, and you know which one you are in.</li>
</ul>

<h2>What settling looks like</h2>
<ul>
<li>You manage him instead of talking to him.</li>
<li>You have stopped telling anyone the truth about your marriage, including God.</li>
<li>Your plan is time: if you can just get to the next season, the next promotion, the last child leaving.</li>
<li>You feel relief when he travels, and you have stopped letting yourself notice it.</li>
</ul>

<h2>When staying is not the question</h2>
${SAFETY_NOTE}
<p>Set this apart from everything above. Abuse, ongoing unrepented betrayal with no willingness to change, and addiction that is actively denied are not seasons to outlast with better attitude. They are situations that need outside people — a counselor, a doctor, your church leadership, sometimes the police. Staying in place while a fire burns is not faith. Getting safe and then fighting for the marriage from a stable position is not abandonment.</p>

<h2>A word for the woman in the middle</h2>
<p>There is a verse people quote at you in this season: "And let us not be weary in well doing: for in due season we shall reap, if we faint not" (Galatians 6:9, KJV). It is usually used to mean endure. Read it again. It assumes you are <em>doing</em> something. Well doing, not well waiting.</p>
<p>So pick the one thing you have not done because you were afraid of the answer. Say the sentence. Make the call. Name the date. You may end up in exactly the same house, with the same man, in the same hard season — and be in an entirely different marriage, because you are in it on purpose.</p>
`,
    faqs: [
      {
        question: 'Is staying in a difficult marriage the same as settling?',
        answer:
          'No. Staying is an active decision with a goal, a request you have made out loud, and a plan if nothing changes. Settling is the absence of all three. The same house and the same spouse can hold either one, which is why the question is answered by what you are doing rather than by how hard it feels.',
      },
      {
        question: 'How long should I keep trying before I decide something else?',
        answer:
          'There is no universal number, and anyone who gives you one does not know your marriage. A more useful frame is a review date rather than a deadline: pick a point three or six months out, write down now what change would have to be visible by then, and bring a counselor or pastor into that review so you are not grading the marriage alone.',
      },
      {
        question: 'Does the Bible require me to stay in an abusive marriage?',
        answer:
          'No. Scripture treats the protection of the vulnerable as a central obligation, and most pastors and Christian counselors distinguish clearly between a hard marriage and a dangerous one. Getting to safety is not divorce and it is not rebellion. If there is violence, call your local emergency number; in the United States, the National Domestic Violence Hotline is 1-800-799-7233.',
      },
    ],
  },

  'five-sentences-end-argument': {
    metaDescription:
      'Five sentences that interrupt a marriage argument before it escalates — what to say, why each one works, and how to use them without sounding scripted.',
    focusKeyword: 'how to stop an argument with your spouse',
    answer:
      'Five sentences interrupt most marriage arguments early: "Can I tell you what I am actually afraid of?", "I think we are arguing about two different things", "You are right about that part", "I am not trying to win this", and "Can we come back to this in twenty minutes? I want to do this well." Each one removes the threat the other person is defending against.',
    html: `
<h2>Why arguments escalate in the first thirty seconds</h2>
<p>Most marriage fights are not about the dishes, the money, or the text message. They are about what the dishes, the money, or the text message seem to prove: that you do not matter to me, that I am being managed, that I am alone in this. Once a person believes that is the claim on the table, they stop discussing the subject and start defending their standing. Everything after that is noise.</p>
<p>The five sentences below do one thing: they take the threat off the table early, while both of you can still hear. None of them require your spouse to cooperate first. That is the point — you only ever control your half.</p>

<h2>1. "Can I tell you what I am actually afraid of here?"</h2>
<p>This converts an accusation into information. "You never call when you are late" is a charge he can disprove. "I am afraid I am not someone you think about during your day" is not a charge at all, and there is nothing to defend against. Say the fear, not the evidence for the fear.</p>

<h2>2. "I think we are arguing about two different things."</h2>
<p>Often true, and almost always de-escalating, because it reframes the two of you as confused rather than opposed. Follow it with the two things as you see them: "You are talking about the money. I am talking about being told after the fact." Now there are two solvable items instead of one unwinnable one.</p>

<h2>3. "You are right about that part."</h2>
<p>Not "you are right," which you may not mean, and not "but." Find the smallest true thing in what he just said and concede it out loud. Conceding a part is the fastest way to signal that you are listening rather than queueing, and a person who feels heard stops repeating himself at volume.</p>

<h2>4. "I am not trying to win this."</h2>
<p>Say it only if it is true, and notice that saying it makes it harder to go on doing the opposite. This sentence names the game you are both playing and declines to play it. It works best said plainly, with no sigh attached, and no list after it.</p>

<h2>5. "Can we come back to this in twenty minutes? I want to do this well."</h2>
<p>Two halves, and both matter. The pause gives your body time to settle — research on marital conflict, including John Gottman's work on physiological flooding, suggests it takes roughly twenty minutes for a flooded nervous system to come back down, which is why a conversation restarted after two minutes restarts exactly where it stopped. The second half — "I want to do this well" — stops the pause from reading as a slammed door. A break without that half is a walkout.</p>

<h2>How to use them without sounding like a script</h2>
<ul>
<li><strong>Pick two.</strong> Five is a list to understand; two is what you will actually find in your mouth at 10pm.</li>
<li><strong>Use them early.</strong> All five work in the first minute. None of them work in the fortieth.</li>
<li><strong>Do not announce the technique.</strong> "I read an article about repair language" is a new argument.</li>
<li><strong>Then stop talking.</strong> Each sentence needs three seconds of silence after it to land. Fill that silence and you have undone it.</li>
</ul>

<h2>What to do when he will not play along</h2>
<p>Sometimes you say the sentence and get contempt back. That is information, not proof the approach failed. Say it once more, calmly, and then end the conversation yourself: "I am not going to do this the loud way. I will be ready when you are." One person can lower the temperature of a room. One person cannot hold a conversation alone — and if every attempt lands the same way for months, the next step is a third person in the room, not a sixth sentence.</p>
`,
    faqs: [
      {
        question: 'What should I say to stop an argument with my husband?',
        answer:
          'Say what you are afraid of instead of what he did: "Can I tell you what I am actually afraid of here?" An accusation invites a defence, while a stated fear has nothing to argue with. If the temperature is already high, ask for twenty minutes and say why: "Can we come back to this in twenty minutes? I want to do this well."',
      },
      {
        question: 'Why twenty minutes and not five?',
        answer:
          'Because the delay is physiological rather than social. Once heart rate and stress hormones spike during conflict, researchers studying couples — John Gottman most prominently — have found it takes roughly twenty minutes of genuine break for the body to settle enough to listen. A five-minute pause usually returns both people to the argument with the same chemistry they left it with.',
      },
      {
        question: 'What if my spouse refuses to de-escalate?',
        answer:
          'You can still stop your half. Say your sentence once, decline to match the volume, and end the conversation rather than win it. If contempt or stonewalling is the consistent response over weeks, the problem is no longer a conversational one, and a counselor or pastor in the room will do more than better phrasing will.',
      },
    ],
  },

  'prayer-for-3am': {
    metaDescription:
      'A short prayer for the woman awake at 3am over her marriage, plus four things to do with your body and mind when sleep will not come.',
    focusKeyword: 'prayer for a troubled marriage at night',
    answer:
      'At 3am you do not need a long prayer, you need a short one you can repeat. Try this: "God, I cannot fix this tonight. Hold what I am afraid of until morning. Give my body sleep and give my mind quiet. Amen." Then write the fear on paper, leave the paper outside the bedroom, and lie back down.',
    html: `
<h2>The prayer</h2>
<blockquote>
<p>Father, it is the middle of the night and I am awake again.</p>
<p>You know what I am turning over, because I have brought it to you every night this week. I do not have new words. I am not asking you to change him before morning. I am asking you to hold this one thing until the sun comes up, because I cannot hold it and sleep at the same time.</p>
<p>Quiet my body. Quiet the sentences in my head that are not true and the ones that are. Keep my children. Keep my husband, wherever he is tonight and whatever he is doing. Keep me from building a case against him in the dark.</p>
<p>And if I am awake because you want me awake, then speak plainly, because I am too tired for riddles.</p>
<p>I will lie down now. Amen.</p>
</blockquote>

<h2>Why 3am is the hardest hour</h2>
<p>There is nothing spiritual about the time itself. Body temperature and cortisol are at their daily low, there is no task in front of you, nobody to talk to, and nothing to interrupt the loop. The thoughts you can manage at 11am feel unanswerable at 3am for reasons that have more to do with your physiology than your faith. Knowing that does not fix it, but it does mean the despair you feel at 3am is not the verdict on your marriage.</p>

<h2>Four things to do with your body, not just your mind</h2>
<ol>
<li><strong>Write the fear down and leave the room.</strong> One sentence on paper, left on the kitchen counter. Not a journal entry — a handoff. You are not solving it, you are putting it somewhere.</li>
<li><strong>Get out of bed if it has been more than twenty minutes.</strong> Lying in the dark rehearsing an argument teaches your body that the bed is where that happens. Sit somewhere dim, do something undemanding, go back when heavy.</li>
<li><strong>Pray one sentence on repeat.</strong> Long prayers need a working mind. At 3am use a short one: "Lord, you are awake. I am not needed." Repetition is not unbelief; it is what a tired person can carry.</li>
<li><strong>Do not check his phone at 3am.</strong> Whatever you find, you will have no capacity to handle it, no one to call, and no sleep afterwards. If it needs looking at, it will still need looking at at 10am, when you have a body that can take the answer.</li>
</ol>

<h2>Three verses for the dark</h2>
<ul>
<li>"I will both lay me down in peace, and sleep: for thou, Lord, only makest me dwell in safety." (Psalm 4:8, KJV)</li>
<li>"Behold, he that keepeth Israel shall neither slumber nor sleep." (Psalm 121:4, KJV) — the watch is already covered. You are not the only one awake.</li>
<li>"It is of the Lord's mercies that we are not consumed, because his compassions fail not. They are new every morning: great is thy faithfulness." (Lamentations 3:22-23, KJV) — new every morning. Not new at 3am. You are allowed to wait for the delivery.</li>
</ul>

<h2>In the morning</h2>
<p>Pick up the paper. Read your sentence in daylight, where most 3am sentences lose about half their size. Then do one small thing about it — send the message, book the appointment, tell one trustworthy person. Night prayer that turns into a morning action is how a season changes. Night prayer that stays at night is just a way to survive, and surviving is allowed too, for a while.</p>
`,
    faqs: [
      {
        question: 'What should I pray when I have no words left?',
        answer:
          'Use a sentence short enough to repeat without concentrating: "God, hold this until morning," or "Lord, you are awake; I am not needed." Scripture includes prayers that are little more than a groan, and the shortest honest sentence is a real prayer. Length is not what makes God hear you.',
      },
      {
        question: 'Is it wrong to be angry at God in the middle of the night?',
        answer:
          'No. A third of the Psalms are complaints, several of them bitter, and they were kept in the hymnbook rather than edited out. Telling God you are angry is a form of staying in the conversation. The danger is not anger spoken to God; it is anger that stops speaking to him at all.',
      },
      {
        question: 'Does praying for my husband at night actually change anything?',
        answer:
          'It reliably changes the person praying, which is not a consolation prize — it is often the thing that makes the next conversation survivable. Whether and how God moves in another person is not something an article can promise you. What prayer at 3am does do is keep you from building your case in the dark, which is the main damage that hour does.',
      },
    ],
  },

  'boundaries-are-not-punishment': {
    metaDescription:
      'A boundary protects the marriage; a punishment protects your pride. One motive test, four checks, and a script for saying a boundary out loud.',
    focusKeyword: 'boundaries vs punishment in marriage',
    answer:
      'A boundary is a statement about what you will do: "If you come home drunk, I will sleep at my sister\'s." A punishment is a move designed to make him feel what you feel. They can look identical from outside. The test is one question: would you still do this if you knew it would never change him?',
    html: `
<h2>The one-question motive test</h2>
<p>Before you draw a line, ask yourself: <strong>would I still do this if I knew for certain it would not change him?</strong></p>
<p>If the answer is yes — because it keeps you safe, keeps your children steady, or keeps you from becoming someone you do not recognise — it is a boundary. If the answer is no, because the whole point is the effect it will have on him, you are holding a lever, not a limit. Levers are not sinful, but they are not boundaries, and calling them boundaries is how a marriage ends up in a cold war that both people describe as healthy.</p>

<h2>The structural difference</h2>
<ul>
<li>A boundary is about <strong>your</strong> behaviour: what you will do, where you will be, what you will not be in the room for.</li>
<li>A punishment is about <strong>his</strong> experience: what he loses, how long he is frozen out, what it will take to be let back in.</li>
<li>A boundary can be stated once, calmly, and then simply kept. A punishment requires an audience and usually needs to be repeated to work.</li>
<li>A boundary has no end date attached to his apology. A punishment ends when you decide he has suffered enough.</li>
</ul>

<h2>Four checks before you draw the line</h2>
<ol>
<li><strong>Is it about one thing?</strong> "I will not discuss our marriage with your mother" is a boundary. "I am done" is a mood.</li>
<li><strong>Can you keep it?</strong> A line you will abandon in four days teaches him that your lines are weather. Choose a smaller line you will actually hold.</li>
<li><strong>Have you said it to his face?</strong> An unannounced boundary is just a change in behaviour he has to decode, and decoding feels like punishment whatever you meant.</li>
<li><strong>Does it leave a door open?</strong> Boundaries protect a relationship you intend to keep having. If there is no door in it anywhere, be honest that you are describing a separation, and say that instead.</li>
</ol>

<h2>How to say one out loud</h2>
<p>Three sentences, in this order, and then stop:</p>
<ol>
<li><strong>The behaviour, specifically.</strong> "When you call me names during an argument --"</li>
<li><strong>What you will do.</strong> "-- I am going to end the conversation and go for a walk."</li>
<li><strong>The reason, which is not an accusation.</strong> "I am not doing it to punish you. I am doing it because I will not be in a marriage where I get used to being spoken to that way."</li>
</ol>
<p>Do not add a fourth sentence. The fourth sentence is always either a threat or an apology, and both of them cost you the first three.</p>

<h2>When he calls it punishment anyway</h2>
<p>He may. A limit feels like a penalty to the person who was used to no limit, and a man who is ashamed often reaches for the word "controlling" before he reaches for the word "fair." You cannot argue someone into experiencing your boundary as kind. What you can do is keep it the same way every time, without a speech, and let twelve weeks of consistency make the argument for you. Boundaries are believed in retrospect.</p>

<h2>The spiritual version of this question</h2>
<p>"Keep thy heart with all diligence; for out of it are the issues of life" (Proverbs 4:23, KJV). Guarding is active work, and it is assigned to you, not to him. Matthew 18:15 has the same shape: you go, you say it plainly, and you say it to the person rather than about him. Both assume that naming a wrong directly is an act of love, not a withdrawal of it.</p>
${SAFETY_NOTE}
`,
    faqs: [
      {
        question: 'What is the difference between a boundary and a punishment?',
        answer:
          'A boundary is a limit on your own participation — what you will do, where you will be — and it holds whether or not the other person changes. A punishment is aimed at the other person\'s experience and ends when you judge they have suffered enough. The quickest test: would you keep this line if you knew it would never change him?',
      },
      {
        question: 'Is setting a boundary unforgiving?',
        answer:
          'No. Forgiveness releases a debt; a boundary governs what happens next. You can fully forgive a betrayal and still decide that phone transparency is a condition of rebuilding, in the same way a bank can forgive a late payment and still ask for collateral. Forgiveness without any change in conditions is not forgiveness, it is a repeat of the same arrangement.',
      },
      {
        question: 'Is separation a boundary or a punishment?',
        answer:
          'It can be either, and the difference is in the stated purpose. A separation framed as "I need safety and a clear head, here is what I am working toward, here is who is helping us" is a boundary. A separation whose timing depends on how sorry he seems is a punishment. Where there is violence or addiction, separation is usually a safety decision rather than a relational one.',
      },
    ],
  },

  'separated-eight-months': {
    metaDescription:
      'A separation that lasted eight months, and the five things that actually brought the marriage back — including the months when nothing worked.',
    focusKeyword: 'separated and got back together marriage',
    answer:
      'Eight months apart did not heal this marriage; it stopped the bleeding so the work could start. What brought it back: one person getting help alone, contact rules that both held, a third party in the room, honest accounting of the original damage, and a slow return rather than a dramatic one.',
    html: `
<p><em>An editorial note: this is a composite account. It is assembled from patterns that recur in separation and reconciliation stories rather than being one named couple's testimony, and it is published as sample content while our own community stories are being prepared with permission. The pattern is real even though the couple is not one specific pair.</em></p>

<h2>Months one and two: the silence we thought was peace</h2>
<p>The first weeks after he moved out were the calmest our house had been in two years. No slammed doors, no 1am arguments, nobody walking on glass. We both mistook that for progress. It was not progress; it was the relief of having stopped hitting a bruise. Nothing had been fixed. The marriage had simply been put down.</p>
<p>What we did in those weeks mattered less than what we did not do. We did not file anything. We did not tell our families it was over. We did not start telling the story in a way that would be hard to walk back. If you are in the first month of a separation, that is the most useful thing on this page: protect your options, and do not narrate your marriage as finished to people whose opinion you will have to live with afterwards.</p>

<h2>Months three to five: the part where it did not work</h2>
<p>We tried to fix it with contact. Long phone calls that turned into the same argument, dinners that ended badly, one weekend that we both still remember as the lowest point. We were negotiating the marriage without either of us having changed anything about ourselves, which is just the old fight in a new venue.</p>
<p>The turn began when we stopped talking about us and each started working alone. He saw someone about his drinking and his temper. I saw someone about why I managed him instead of talking to him, and why I had decided somewhere around year three that asking for anything was undignified. Neither of us was doing it for the marriage at that point. We were doing it because we were tired of being the person we had become.</p>

<h2>Month six: the week everything turned</h2>
<p>It was not a grand gesture. He sent a message that said, roughly: I have been telling our story as if your reaction was the problem. It was not. I did this, and then I did this, and I made you prove it. There was no request in the message. No "so can I come home." Just an account, with nothing asked for in exchange.</p>
<p>That is the thing I would tell anyone waiting for a change in their spouse. The signal is not emotion — we had both cried plenty. The signal is <strong>an accurate account with no bill attached</strong>. Remorse that comes with an invoice is still about the person giving it.</p>

<h2>What actually brought us back</h2>
<ol>
<li><strong>Help taken separately, before anything joint.</strong> Two people working on themselves gave the joint work something to stand on.</li>
<li><strong>Contact rules we both kept.</strong> Two calls a week, a set evening, no relationship talk by text. Boring, and it stopped the weekly collapse.</li>
<li><strong>A third person in the room.</strong> Our counselor interrupted the loop we could not interrupt ourselves. Everything we did alone, we did in circles.</li>
<li><strong>An honest accounting of the original damage.</strong> Not a general apology. The specifics, out loud, by the person who did them.</li>
<li><strong>A slow return.</strong> He moved back over six weeks, not in one afternoon. Each step had a conversation attached. Nothing romantic about it, and it is the reason the return held.</li>
</ol>

<h2>What we would tell you</h2>
<p>Separation is not a verdict and it is not a strategy. It is a pause, and a pause only helps if somebody uses it. The couples we know who came back used the time; the ones who did not came back to exactly the marriage they left, usually inside a year.</p>
<p>And if you are the only one using the time right now, that is not wasted. We did not start together. One of us started, and the other one eventually had to decide what to do about a spouse who was changing.</p>
`,
    faqs: [
      {
        question: 'Can a marriage survive a long separation?',
        answer:
          'Yes, and many do — but the length of the separation is not what determines it. What matters is whether the time is used: individual help, agreed contact rules, and a third party in the room. A separation where nothing changes tends to return the couple to the same marriage they paused, often within a year.',
      },
      {
        question: 'How do I know if my spouse has really changed?',
        answer:
          'Look for an accurate account with nothing asked for in exchange. Tears, promises and gifts are all compatible with no change at all. A spouse who can state specifically what he did, without framing your reaction as the real problem and without attaching a request to the apology, is showing you something that is difficult to fake over weeks.',
      },
      {
        question: 'Should we have contact during a separation?',
        answer:
          'Usually yes, but on rules you both agree to in advance — a set number of calls, a fixed evening, no relationship negotiation over text. Unstructured contact during a separation tends to recreate the argument in a new venue. Where there has been violence, contact arrangements should be made with a counselor or advocate rather than between the two of you.',
      },
    ],
  },

  'proverbs-24-3-devotional': {
    metaDescription:
      'Proverbs 24:3-4 gives three verbs for a home: built, established, filled. Why the order matters, and what goes wrong when we skip to the third.',
    focusKeyword: 'Proverbs 24:3 meaning',
    answer:
      'Proverbs 24:3-4 describes a house that is built by wisdom, established by understanding, and filled by knowledge. The three verbs are sequential: structure first, stability second, abundance last. Most marriages in trouble are not short of affection — they are trying to be filled before they have been built or established.',
    html: `
<h2>The text</h2>
<blockquote>
<p>"Through wisdom is an house builded; and by understanding it is established: And by knowledge shall the chambers be filled with all precious and pleasant riches." (Proverbs 24:3-4, KJV)</p>
</blockquote>
<p>Three verbs, and they are ordinary construction words — the kind of language a builder would use about an actual house. The Hebrew word for house, <em>bayit</em>, means both the building and the household living in it, which is why this proverb has been read as marriage counsel for three thousand years without anyone having to stretch it.</p>

<h2>Built: the structure you cannot see</h2>
<p>Building is the unglamorous stage. Footings, frame, the decisions nobody photographs. In a marriage it is the agreements: how money is decided, what happens when we disagree, who we tell the truth to about us, what Sunday looks like. Couples skip this because it is boring and because, early on, affection does the work that structure is supposed to do.</p>
<p>Then a hard year arrives and the affection is spent. What is left holding the roof is whatever you built, and "we love each other" is not a load-bearing wall.</p>

<h2>Established: the part that survives weather</h2>
<p>Establishing is different from building. A house can be built and still shift. Establishing is what makes it stable over time — repetition, reliability, the same answer on Thursday as on Monday. Understanding, in Proverbs, is rarely about information; it is the ability to see how things actually work and act accordingly.</p>
<p>In practice this is unexciting and decisive: you come home when you said you would. The argument on Tuesday does not get reopened on Friday. Your wife knows what you will do when her mother calls because you have done the same thing eleven times. Trust is not restored by intensity. It is established by repetition, which is why it takes so long and why it breaks so fast.</p>

<h2>Filled: the part everybody wants first</h2>
<p>Only in verse 4 do the chambers get filled with "precious and pleasant riches" — the warmth, the pleasure, the full rooms. Notice it is last, and notice it is a consequence rather than a project. You cannot fill a house that is not standing. You can carry the furniture in, but it will be in a building that shifts every time the wind changes.</p>
<p>This is the error most couples in crisis are making, and it is a sympathetic one. We try to fix a marriage with a holiday, a weekend away, a renewed intimacy, a new church. All good things, all of them filling, none of them building. The weekend is lovely and the following Wednesday is identical to the one before it, because nothing structural moved.</p>

<h2>Where to start if you are reading this in a bad season</h2>
<ul>
<li><strong>Diagnose honestly.</strong> Which verb is actually missing in your home — built, established, or filled? Most people can answer this in ten seconds.</li>
<li><strong>Work that one.</strong> If nothing is built, pick one agreement and make it this week. If nothing is established, pick one promise and keep it for a month without mentioning it.</li>
<li><strong>Stop trying to fill.</strong> Just for a season. The filling is promised in verse 4, and verse 4 comes after verse 3.</li>
</ul>

<h2>A prayer</h2>
<p>Lord, give me wisdom for the part of my house nobody sees, understanding for the part that keeps shifting, and the patience to let the filling come last. Amen.</p>
`,
    faqs: [
      {
        question: 'What does Proverbs 24:3 mean?',
        answer:
          'It says a house is built by wisdom and made stable by understanding, with verse 4 adding that its rooms are filled by knowledge. Read as a sequence, it teaches that a household needs structure first, consistency second, and abundance last — and that the pleasant things are the result of the first two rather than a substitute for them.',
      },
      {
        question: 'What is the difference between "built" and "established" in Proverbs 24:3?',
        answer:
          'Building is construction: putting the structure in place at all. Establishing is what keeps it from shifting once it stands — stability over time. In a marriage, building is making the agreement; establishing is keeping it the same way for long enough that your spouse stops braced for the exception.',
      },
      {
        question: 'Is the "house" in Proverbs 24:3 a building or a family?',
        answer:
          'Both. The Hebrew word bayit covers the physical house and the household that lives in it, and Proverbs uses it in both senses — Proverbs 14:1 has a woman building or tearing down her house in exactly this double sense. That is why the proverb reads naturally as instruction about a family rather than a construction project.',
      },
    ],
  },

  'first-hour-after-you-find-out': {
    metaDescription:
      'What to do in the first hour after you discover a betrayal: eight steps that protect your safety, your evidence and your options while nothing feels steady.',
    focusKeyword: 'what to do after discovering infidelity',
    answer:
      'In the first hour after discovering a betrayal: get somewhere physically safe, write down exactly what you know before you confront anyone, do not delete or destroy what you found, call one steady person rather than family, eat and drink something, and make no permanent decision tonight. Confrontation and decisions belong to a later hour, not this one.',
    html: `
<h2>Read this first</h2>
<p>You are probably shaking, and your judgement is not currently yours. That is not a weakness — it is what a nervous system does under acute shock. Everything below is designed for someone who cannot think, which is why it is a list and not an argument.</p>
${SAFETY_NOTE}

<h2>The first hour, in order</h2>
<ol>
<li><strong>Put yourself somewhere safe and contained.</strong> A car, a locked bathroom, a friend's kitchen. Not a corridor, not the street, not the room he is in. If the children are present, your first job is the room they are in, not the conversation you want to have.</li>
<li><strong>Write down what you actually know.</strong> On paper or in a note only you can see: what you saw, where, at what time, in what words. Shock rewrites memory within hours, and in three days you will need the version you wrote now rather than the version you have rehearsed since.</li>
<li><strong>Do not delete, forward, or destroy anything.</strong> Not the messages, not the photographs, not the browser history. You may want them for a counselor, a pastor, or a lawyer, and in the first hour you cannot know which. Screenshot rather than confront. Save rather than send.</li>
<li><strong>Do not post, and do not tell his family.</strong> Anything said in the first hour cannot be unsaid, and the people you tell tonight are the people you will negotiate with for years. One exception: if the situation involves a child's safety, tell the people who can act.</li>
<li><strong>Make one phone call, to one steady person.</strong> Not the most sympathetic person you know — the steadiest. Someone who will sit with you rather than build the case with you. Say out loud: "I am not deciding anything tonight."</li>
<li><strong>Drink water and eat something small.</strong> This sounds like the least important item on the list and it is not. You will be running on adrenaline for hours, and every bad decision available to you tonight gets more likely as your blood sugar falls.</li>
<li><strong>Delay the confrontation if you can.</strong> There is no prize for confronting him within the hour. A conversation you have while flooded will be the one you both quote at each other for two years. If it is already happening, say as little as possible: "I know. I am not doing this tonight."</li>
<li><strong>Make no permanent decision before you have slept.</strong> Not leaving for good, not forgiving, not calling a lawyer, not promising to stay. Every one of those decisions is still available tomorrow, and tomorrow you will have part of your mind back.</li>
</ol>

<h2>What not to believe tonight</h2>
<ul>
<li><strong>"I should have known."</strong> Being deceived is evidence that someone deceived you.</li>
<li><strong>"This is about me."</strong> Betrayal is almost never a verdict on a spouse's adequacy, however exactly it was aimed there.</li>
<li><strong>"I have to decide now."</strong> You do not. The only genuine deadlines in the first hour are safety ones.</li>
<li><strong>"Nobody can know."</strong> Secrecy is what let this grow. You will need two or three people, chosen carefully, not nobody and not everybody.</li>
</ul>

<h2>In the first week</h2>
<p>Three things, in this order: a doctor if there is any risk to your health, a counselor who works with betrayal trauma specifically, and one or two people who will tell you the truth. If you want to understand what the following months ask of you, read <a href="/blog/boundaries-are-not-punishment">Boundaries Are Not Punishment</a> before you set any conditions, and <a href="/blog/staying-is-not-settling">When Staying Is Not the Same as Settling</a> before you decide what you are doing.</p>
<p>"Cast thy burden upon the Lord, and he shall sustain thee" (Psalm 55:22, KJV). Sustain, not solve. Tonight you only need to be sustained.</p>
`,
    faqs: [
      {
        question: 'Should I confront my spouse immediately after finding out?',
        answer:
          'Usually no. A confrontation in the first hour happens while your body is flooded and tends to produce sentences both of you quote back for years. Write down what you know, secure what you found, and have the conversation when you have slept and ideally when a counselor or pastor is available. If you cannot avoid it, say as little as possible.',
      },
      {
        question: 'Should I tell the children?',
        answer:
          'Not in the first hour, and not the details at any point. Children need to know they are safe and that the adults are handling it; they do not need the evidence or a parent\'s case against the other parent. Age-appropriate, factual, and jointly agreed where possible — which is a conversation for a later week, usually with help.',
      },
      {
        question: 'Should I move out that night?',
        answer:
          'Only for safety. If there is any threat of violence, leave and call for help — in the United States, the National Domestic Violence Hotline is 1-800-799-7233. Absent danger, leaving the house in the first hour tends to cost you options, including legal ones in some jurisdictions, and nothing about the decision gets worse by waiting until morning.',
      },
    ],
  },

  'praying-alone': {
    metaDescription:
      'How to carry the spiritual weight of a marriage alone for a season — without resentment hardening into contempt. Four practices and one honest prayer.',
    focusKeyword: 'praying for a husband who will not pray',
    answer:
      'If your husband will not pray with you, pray without him and stop making his participation the measure of your faith. Keep your own practice small enough to sustain, pray for him rather than at him, say the invitation once a season rather than weekly, and tell one person the truth so resentment has somewhere to go.',
    html: `
<h2>Why this one hurts differently</h2>
<p>A husband who will not pray with you is not only a spiritual disappointment; it is a loneliness with a religious accent. You are not just carrying the marriage, you are carrying the part of it you thought would carry you. And it is hard to complain about out loud, because the complaint sounds pious and feels like pride.</p>
<p>Name it accurately and it gets easier to carry: this is grief, not failure. You are grieving a marriage you expected, led by a man you hoped would lead it. Grief can be brought to God directly. Disappointment that pretends to be patience cannot.</p>

<h2>The line between praying for him and praying at him</h2>
<p>Praying at him sounds like this, out loud at the table, with him in the room: "Lord, help my husband to finally take his responsibility seriously." Everyone present knows what that is. It is an argument with an amen on the end, and it will cost you years.</p>
<p>Praying for him is private, specific, and does not require him to overhear it. "Give him a friend who tells him the truth." "Keep him on the drive home." "Show me what he is actually afraid of." The difference is not the theology, it is whether the prayer is addressed to God or aimed at a listener.</p>

<h2>Four practices for a one-sided season</h2>
<ol>
<li><strong>Make your own practice small and non-negotiable.</strong> Ten minutes, same time, same chair. Not an hour you will abandon in nine days. The point is that it does not depend on him, which means it cannot be taken from you by his mood.</li>
<li><strong>Say the invitation once a season, not once a week.</strong> "I would love to pray with you. The offer stands and I am not going to keep asking." Then keep that promise. A weekly ask becomes a scoreboard, and nobody has ever been shamed into prayer.</li>
<li><strong>Pray for your own view of him.</strong> Months of praying alone can quietly turn a husband into a project, then into a defendant. Ask specifically to keep seeing him as a man rather than a case.</li>
<li><strong>Tell one trustworthy person the truth.</strong> A mentor, a mature friend, a counselor. Resentment without an outlet goes inward and comes out as contempt, and contempt is the thing marriages do not survive. One honest conversation a month is not disloyalty.</li>
</ol>

<h2>About 1 Peter 3</h2>
<p>Someone will quote 1 Peter 3:1-2 at you: the passage about a husband being won without a word by his wife's conduct. It is a real text and it has been real comfort to many women. It has also been used to tell women to endure things nobody should endure, which is a misuse of a passage that in its own context is about witness, not about silence under harm. Read it as encouragement that your steady life is not wasted. Do not read it as instruction to stop speaking, and never as instruction to stay in danger.</p>

<h2>A prayer for the season</h2>
<blockquote>
<p>Father, I am praying alone again. Thank you that this counts.</p>
<p>Keep my husband today — his body, his work, his mind, the drive home. Give him one person who tells him the truth. Do what I cannot do, which is almost all of it.</p>
<p>And keep me. Keep me from scorekeeping, from the sigh I use instead of a sentence, from a spiritual pride that would make me unbearable to live with. If I am going to carry this for another year, make me someone worth coming home to while I carry it. Amen.</p>
</blockquote>
<p>Related reading: <a href="/blog/prayer-for-3am">A Prayer for the Woman Awake at 3am</a> and <a href="/blog/boundaries-are-not-punishment">Boundaries Are Not Punishment</a>.</p>
`,
    faqs: [
      {
        question: 'How do I pray for a husband who refuses to pray with me?',
        answer:
          'Pray privately and specifically — for his safety, his friendships, his honesty, and for your own view of him — rather than praying out loud in his hearing about what he should become. Keep your own practice short enough to sustain daily, and make the invitation to pray together once a season rather than once a week so it never becomes a scoreboard.',
      },
      {
        question: 'How long should I carry the spiritual weight of my marriage alone?',
        answer:
          'As long as the carrying leaves you recognisable. The warning sign is not tiredness, it is contempt: when you stop being able to see your husband as a man and start seeing a case. If that line is near, bring in a counselor or mentor, because a season of praying alone is survivable while a marriage that has turned to contempt generally is not.',
      },
      {
        question: 'Should I keep asking my husband to pray with me?',
        answer:
          'Ask clearly, once, and then let the offer stand without repeating it on a schedule. Repeated asking turns prayer into a test he is failing, and people rarely pray their way out of shame. What tends to move a reluctant spouse over time is a wife whose own practice is steady and unresentful, not a weekly reminder of the gap.',
      },
    ],
  },

  'the-repair-attempt': {
    metaDescription:
      'A repair attempt is the small move that stops a marriage argument escalating. What one sounds like, nine examples, and how to receive one well.',
    focusKeyword: 'repair attempt marriage',
    answer:
      'A repair attempt is any small move — a sentence, a touch, a joke, an admission — that interrupts an argument and signals "we are still on the same side." Marriage researchers, John Gottman most prominently, treat whether these attempts land as one of the clearest markers separating couples who recover from those who do not.',
    html: `
<h2>What a repair attempt actually is</h2>
<p>It is deliberately unimpressive. A hand on a shoulder mid-sentence. "Hold on, I am being unfair." A ridiculous voice that makes you both break. "Can we start this part again?" None of it resolves the issue being argued about. That is not what it is for. A repair attempt is a message about the relationship rather than the subject: <em>whatever this is, you are not my enemy.</em></p>
<p>Couples who recover well are not the ones who argue less. They are the ones whose small moves get picked up. The argument still happens; it just stops escalating, because somebody reached and somebody took the hand.</p>

<h2>What the research actually says</h2>
<p>This is Gottman's most quoted and most mangled finding. In his lab studies, trained coders watching couples discuss a disagreement were able to classify which marriages would later end at strikingly high rates, and the presence or absence of successful repair was among the strongest signals in that classification.</p>
<p>Two honest caveats, because a citation without them is marketing. Those accuracy figures come from models fitted to couples whose outcomes were already known, which makes them a description of a pattern rather than a prediction about your marriage. And the research is observational: it shows that repair and recovery travel together, not that a well-timed joke causes a marriage to last. Read it as "this is where to look," not as a scorecard.</p>

<h2>Nine repair attempts that tend to land</h2>
<ul>
<li>"Hold on. I am being unfair."</li>
<li>"Can I try that again?"</li>
<li>"That part is true."</li>
<li>"I am on your side, even now."</li>
<li>"I am getting loud. Give me a minute."</li>
<li>"What did you hear me say? Because that is not what I meant."</li>
<li>"I miss you." (Mid-argument. It is disarming precisely because it is off-topic.)</li>
<li>A hand on an arm, with no words at all.</li>
<li>"We are both tired and this is a Tuesday problem. Can it be a Saturday problem?"</li>
</ul>
<p>What they have in common: each one is short, none of them is a concession on the actual issue, and none of them requires the other person to admit anything to work.</p>

<h2>Receiving one is the harder skill</h2>
<p>Most repair attempts do not fail because they were badly made. They fail because they arrive while the other person still needs the point acknowledged, and being invited to laugh at that moment feels like being dismissed. So receiving well usually means doing two things at once: take the hand, keep the subject.</p>
<p>"Thank you. I still want to finish this, but thank you." That sentence accepts the message about the relationship while declining to drop the issue — and it is the single most useful sentence in this entire article.</p>

<h2>Why they fail, and what to do about it</h2>
<ul>
<li><strong>Made too late.</strong> After twenty minutes of escalation, nobody can hear a joke. Make the move in the first two minutes.</li>
<li><strong>Used as a lid.</strong> If a repair attempt is really "stop talking about this," it will be heard that way. Repair pauses an argument; it does not cancel it.</li>
<li><strong>Contempt in the room.</strong> Where there is contempt — eye-rolling, mockery, the tone reserved for someone beneath you — repair attempts bounce. Contempt has to go first, and that is usually work for a counselor rather than a technique.</li>
<li><strong>No repair vocabulary at all.</strong> Some couples have never had one. Pick three sentences from the list above together, out of an argument, and agree they are allowed. Agreeing on them in advance is what makes them usable later.</li>
</ul>

<h2>This week</h2>
<p>Try one, early, in a small disagreement that does not matter. Repair is a skill with muscle memory, and nobody learns it in the fight that counts. If you want the sentences that keep you out of the fight in the first place, read <a href="/blog/five-sentences-end-argument">Five Sentences That End an Argument Before It Starts</a>.</p>
`,
    faqs: [
      {
        question: 'What is a repair attempt in a marriage?',
        answer:
          'A repair attempt is a small move during conflict — a sentence, a touch, a joke, an admission of unfairness — that signals you are still on the same side. It does not resolve the disagreement. Its job is to stop the escalation long enough for the disagreement to be discussed rather than fought.',
      },
      {
        question: 'What should I do when my repair attempts get rejected?',
        answer:
          'Make them earlier and smaller, and check whether the attempt is really an attempt to end the conversation. A rejected repair usually means the other person still needs the point acknowledged first, so concede the smallest true thing and then reach again. Where every attempt is met with mockery or eye-rolling, the obstacle is contempt, and that needs a counselor rather than better timing.',
      },
      {
        question: 'Can humour be a repair attempt?',
        answer:
          'Yes, and it is one of the most effective kinds when it is shared rather than aimed. A joke about the absurdity of the situation invites your spouse to stand next to you; a joke about your spouse is contempt wearing a costume. If you cannot tell which one you are about to make, use a plain sentence instead.',
      },
    ],
  },
}

/**
 * The written body for a video post.
 *
 * The page carries the video's own title and the one-line summary written
 * beside it in src/lib/blog-directory.ts, and nothing beyond that about what
 * is said in it: the videos are not readable from this environment, and an
 * invented summary would put a claim we cannot check into the page's
 * structured data. What the body adds is what MyVow can say for certain --
 * that the video plays here, what to do with it, and which articles carry the
 * same subject in writing.
 *
 * The cross-links are the part that earns its place for search: they are what
 * turns eight watch pages into part of the blog rather than eight dead ends.
 */
export function videoArticleBody(video: {
  title: string
  /** The standfirst; also the meta description. Falls back to a generic line. */
  videoSummary?: string | null
  relatedSlugs?: string[]
}): ArticleBody {
  const { title } = video
  const summary = video.videoSummary?.trim()
  const related = (video.relatedSlugs ?? [])
    .map((slug) => {
      const t = RELATED_TITLES[slug]
      return t ? `<li><a href="/blog/${slug}">${t}</a></li>` : ''
    })
    .filter(Boolean)
    .join('')

  return {
    metaDescription:
      summary ??
      `Watch "${title}" in full on MyVow. The video plays on this page — no YouTube account, no sign-in, and no recommended feed afterwards.`,
    focusKeyword: title.toLowerCase(),
    answer:
      (summary ? `${summary} ` : '') +
      `Press play and "${title}" streams here on MyVow, so you do not need a YouTube account and you are not handed a feed of unrelated recommendations when it ends.`,
    html: `
<h2>Watch it here</h2>
<p>Press play above. Nothing loads from a video host until you do, and when the video finishes you are still on MyVow rather than somewhere else. No account, no sign-in, no autoplay into something you did not choose.</p>

<h2>How to get the most out of it</h2>
<ul>
<li><strong>Watch with a pen.</strong> One page, one column. Write down only the sentences you would repeat to someone else.</li>
<li><strong>Pick one thing.</strong> Not five. One sentence you will actually say, or one habit you will actually try this week.</li>
<li><strong>Do not forward it to your spouse mid-argument.</strong> A video sent as evidence is heard as an accusation. Watch it first, then talk.</li>
<li><strong>Pray before you reply.</strong> Whatever this stirred up, the first conversation after it goes better when it is not the conversation you rehearsed while watching.</li>
</ul>
${related ? `<h2>Keep reading</h2><ul>${related}</ul>` : ''}
`,
    faqs: [
      {
        question: 'Do I need a YouTube account to watch this?',
        answer:
          'No. The video plays inside this page on MyVow. You do not need an account anywhere, and you do not have to leave the site to watch it from beginning to end.',
      },
      {
        question: 'Can I watch it on my phone?',
        answer:
          'Yes. The player fills the width of the screen on a phone and plays inline rather than taking over the display, so you can scroll the notes underneath while it runs.',
      },
      {
        question: 'Is anything loaded before I press play?',
        answer:
          'No. The page shows a still image until you press play, and the video player itself is only loaded at that moment. Nothing is requested from the video host while you are simply reading the page.',
      },
    ],
  }
}

/** Titles for the cross-links used by videoArticleBody. Kept here so a renamed article does not leave a dead label. */
const RELATED_TITLES: Record<string, string> = {
  'staying-is-not-settling': 'When Staying Is Not the Same as Settling',
  'five-sentences-end-argument': 'Five Sentences That End an Argument Before It Starts',
  'prayer-for-3am': 'A Prayer for the Woman Awake at 3am',
  'boundaries-are-not-punishment': 'Boundaries Are Not Punishment',
  'separated-eight-months': 'We Were Separated for Eight Months. Here Is What Brought Us Back.',
  'proverbs-24-3-devotional': 'Proverbs 24:3 — Built, Established, Filled',
  'first-hour-after-you-find-out': 'What to Do in the First Hour After You Find Out',
  'praying-alone': 'Praying for a Husband Who Will Not Pray With You',
  'the-repair-attempt': 'The Repair Attempt: The Smallest Move That Saves a Marriage',
}

/** Strips tags so a body can be word-counted or excerpted. */
export function articleText(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
