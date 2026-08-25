import { parseCovenantMessage } from '../src/lib/covenant-parser';

describe('parseCovenantMessage', () => {
  it('should parse text and JSON data correctly', () => {
    const input = `I hear you, this is a difficult time.
\`\`\`json
{
  "risk_level": "moderate",
  "next_steps": ["Step 1", "Step 2"]
}
\`\`\``;
    
    const result = parseCovenantMessage(input);
    expect(result.text).toBe('I hear you, this is a difficult time.');
    expect(result.data).toEqual({
      risk_level: 'moderate',
      next_steps: ['Step 1', 'Step 2']
    });
  });

  it('should fallback to just text if JSON is incomplete', () => {
    const input = `I hear you, this is a difficult time.
\`\`\`json
{
  "risk_level": "mode`;
    
    const result = parseCovenantMessage(input);
    expect(result.text).toBe(input);
    expect(result.data).toBeNull();
  });

  it('should return null data if no JSON block is present', () => {
    const input = 'Just a regular message without JSON.';
    const result = parseCovenantMessage(input);
    expect(result.text).toBe(input);
    expect(result.data).toBeNull();
  });
});
