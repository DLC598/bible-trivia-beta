/* PREVIEW ONLY. Not part of the site. Replaces the Supabase backend with a few SAMPLE questions
   so the upgraded app can be tried without a database key. Nothing is sent anywhere. */
(function () {
  window.BT_PREVIEW = true;
  const T = '2026-12-20T12:00:00Z';
  const rows = [
    ['BTQ-90001', 'Gospels', 'Easy', 'In which town was Jesus born?', 'Bethlehem', 'Matthew 2:1', 'Now after Jesus was born in Bethlehem of Judea in the days of Herod the king, behold, wise men from the east came to Jerusalem,', 'Micah 5:2 had named Bethlehem as the birthplace of Israel’s coming ruler.'],
    ['BTQ-90002', 'Gospels', 'Easy', 'What is the shortest verse in the English Bible?', '“Jesus wept.”', 'John 11:35', 'Jesus wept.', ''],
    ['BTQ-90003', 'Geography', 'Medium', 'On which mountain did Elijah confront the prophets of Baal?', 'Mount Carmel', '1 Kings 18:19', 'Now therefore send and gather all Israel to me at Mount Carmel, and the 450 prophets of Baal and the 400 prophets of Asherah, who eat at Jezebel’s table.', ''],
    ['BTQ-90004', 'Geography', 'Easy', 'Which river was Jesus baptized in?', 'The Jordan River', 'Mark 1:9', '', ''],
    ['BTQ-90005', 'Doctrine', 'Medium', 'According to Ephesians 2, by what are we saved through faith?', 'By grace', 'Ephesians 2:8', 'For by grace you have been saved through faith. And this is not your own doing; it is the gift of God,', 'Paul stresses that salvation is God’s gift, not a reward for works.'],
    ['BTQ-90006', 'Doctrine', 'Hard', 'What does Hebrews 11:1 call the assurance of things hoped for?', 'Faith', 'Hebrews 11:1', 'Now faith is the assurance of things hoped for, the conviction of things not seen.', ''],
    ['BTQ-90007', 'History', 'Easy', 'Who led the Israelites out of Egypt?', 'Moses', 'Exodus 3:10', 'Come, I will send you to Pharaoh that you may bring my people, the children of Israel, out of Egypt.', ''],
    ['BTQ-90008', 'History', 'Medium', 'Which king of Judah found the Book of the Law during temple repairs?', 'Josiah', '2 Kings 22:8', 'And Hilkiah the high priest said to Shaphan the secretary, “I have found the Book of the Law in the house of the LORD.” And Hilkiah gave the book to Shaphan, and he read it.', 'The discovery led Josiah to renew the covenant and reform worship in Judah.'],
    ['BTQ-90009', 'People', 'Easy', 'Who was swallowed by a great fish?', 'Jonah', 'Jonah 1:17', 'And the LORD appointed a great fish to swallow up Jonah. And Jonah was in the belly of the fish three days and three nights.', ''],
    ['BTQ-90010', 'People', 'Medium', 'Who was the mother of Samuel?', 'Hannah', '1 Samuel 1:20', 'And in due time Hannah conceived and bore a son, and she called his name Samuel, for she said, “I have asked for him from the LORD.”', ''],
    ['BTQ-90011', 'Writings', 'Easy', 'Complete the verse: “The LORD is my shepherd; …”', 'I shall not want.', 'Psalm 23:1', 'The LORD is my shepherd; I shall not want.', ''],
    ['BTQ-90012', 'Writings', 'Medium', 'Which book says “Trust in the LORD with all your heart”?', 'Proverbs', 'Proverbs 3:5', 'Trust in the LORD with all your heart, and do not lean on your own understanding.', '']
  ].map(([id, category, difficulty, question, answer, reference, passage_text, explanation]) =>
    ({ id, category, difficulty, question, answer, reference, passage_text, explanation: explanation || null, translation: null, updated_at: T }));

  const params = new URLSearchParams(location.search);
  let failQuestions = params.has('fail'); // ?fail shows the error screen until Try Again is tapped
  const realFetch = window.fetch.bind(window);
  const calls = window.__previewCalls = [];
  const json = (body, status = 200, headers = {}) => new Response(body == null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  const wait = ms => new Promise(r => setTimeout(r, ms));

  window.fetch = async function (input, init = {}) {
    const url = String(input && input.url ? input.url : input);
    if (!url.includes('.supabase.co/')) return realFetch(input, init);
    const u = new URL(url); const method = (init.method || 'GET').toUpperCase();
    const headers = init.headers || {};
    calls.push({ method, path: u.pathname, query: u.search, body: init.body ? JSON.parse(init.body) : null });
    await wait(250);
    if (u.pathname.endsWith('/rest/v1/questions')) {
      if (failQuestions) throw new TypeError('Load failed (sample: network off)');
      if (u.searchParams.get('limit') === '1') return json([{ updated_at: T }], 200, { 'Content-Range': `0-0/${rows.length}` });
      const [from, to] = String(headers.Range || '0-999').split('-').map(Number);
      const page = rows.slice(from, to + 1);
      return json(page, 200, { 'Content-Range': `${from}-${from + page.length - 1}/${rows.length}` });
    }
    if (u.pathname.endsWith('/rest/v1/announcements')) return json([{ announcement_id: 'sample-1', message: 'Sample announcement: this is the upgraded app running on sample questions.', created_at: T }]);
    if (u.pathname.endsWith('/rest/v1/app_sessions') && method === 'GET') return json([]);
    if (u.pathname.includes('/functions/v1/')) return json({ ok: true }, 201);
    return json(null, 201);
  };
  document.addEventListener('click', e => { if (e.target && e.target.id === 'retryBtn') failQuestions = false; }, true);

  document.addEventListener('DOMContentLoaded', () => {
    const tag = document.createElement('div');
    tag.textContent = 'SAMPLE DATA · preview only';
    tag.setAttribute('style', 'position:fixed;left:50%;bottom:calc(4px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:60;padding:3px 10px;border-radius:999px;background:#6B2A3A;color:#fff;font:700 11px/1.3 system-ui,sans-serif;letter-spacing:.04em;pointer-events:none;opacity:.92');
    document.body.appendChild(tag);
  });
})();
