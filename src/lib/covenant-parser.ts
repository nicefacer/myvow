export function parseCovenantMessage(content: string) {
  const jsonMatch = content.match(/```json\n([\s\S]*?)\n```/);
  if (!jsonMatch) return { text: content, data: null };
  
  const text = content.replace(/```json\n[\s\S]*?\n```/, '').trim();
  try {
    const data = JSON.parse(jsonMatch[1]);
    return { text, data };
  } catch (e) {
    return { text: content, data: null }; // Fallback if incomplete/invalid JSON during streaming
  }
}
