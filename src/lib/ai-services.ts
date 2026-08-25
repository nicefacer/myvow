import OpenAI from 'openai'

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
})

export interface AIRequest {
  prompt: string
  context?: string
  action: 'expand' | 'rewrite' | 'summarize' | 'seo' | 'generate'
  tone?: string
  targetAudience?: string
  maxLength?: number
}

export interface AIResponse {
  content: string
  usage?: {
    prompt_tokens: number
    completion_tokens: number
    total_tokens: number
  }
  suggestions?: string[]
}

export interface SEOAnalysis {
  score: number // 0-100
  suggestions: string[]
  keywordDensity: Record<string, number>
  readability: {
    score: number
    gradeLevel: string
  }
}

export async function generateWithAI(request: AIRequest): Promise<AIResponse> {
  const systemPrompt = `You are a faith-based content assistant for MyVow (Restoring homes, one vow at a time), 
  a Christian NGO focused on marriage restoration. 

  Guidelines:
  - Always align content with biblical principles and Christian values
  - Use encouraging, hopeful, and grace-filled language
  - Reference scripture appropriately (book chapter:verse format)
  - Avoid denominational bias; focus on universal Christian truths
  - Prioritize practical application over theological debate
  - Maintain a warm, pastoral tone suitable for couples in various stages of marriage

  ${request.tone ? `Tone: ${request.tone}` : ''}
  ${request.targetAudience ? `Audience: ${request.targetAudience}` : ''}
  `

  const actionPrompts: Record<string, string> = {
    expand: `Expand on this content with more depth, examples, and practical applications while maintaining the original message:`,
    rewrite: `Rewrite this content to be clearer, more engaging, and better organized while preserving the core message:`,
    summarize: `Create a concise summary of this content that captures the key points for a blog excerpt or social media:`,
    seo: `Optimize this content for SEO while maintaining its faith-based message. Include:
      - A compelling meta description (150-160 chars)
      - Suggested focus keyword
      - Header structure improvements
      - Internal linking suggestions for myvow.app`,
    generate: `Create original content based on this prompt for a Christian marriage ministry blog:`
  }

  const userPrompt = `${actionPrompts[request.action]}

  ${request.context ? `Context:\n${request.context}\n\n` : ''}
  
  Request: ${request.prompt}
  
  ${request.maxLength ? `Keep response under ${request.maxLength} words.` : ''}
  
  Format the response in clean HTML with proper semantic tags (p, h2, h3, ul, li, blockquote for scripture).`

  try {
    const completion = await openai.chat.completions.create({
      model: "gpt-4-turbo",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      temperature: 0.7,
      max_tokens: request.action === 'summarize' ? 300 : 2000,
    })

    return {
      content: completion.choices[0].message.content || '',
      usage: completion.usage || undefined,
    }
  } catch (error) {
    console.error('OpenAI API error:', error)
    throw new Error('Failed to generate AI content. Please try again.')
  }
}

export async function optimizeForSEO(content: string): Promise<SEOAnalysis> {
  // This would integrate with an SEO analysis API or use a library like 'seo-analyzer'
  // For now, returning a mock implementation
  
  const keywords = ['marriage restoration', 'christian counseling', 'biblical marriage', 'faith and family']
  const contentLower = content.toLowerCase()
  
  const density = Object.fromEntries(
    keywords.map(kw => [kw, (contentLower.match(new RegExp(kw, 'g')) || []).length])
  )
  
  return {
    score: 78, // Would be calculated based on real analysis
    suggestions: [
      'Add more internal links to related MyVow programs',
      'Include a clear call-to-action for workshop registration',
      'Consider adding a FAQ section for featured snippet optimization',
      'Meta description could be more compelling with emotional trigger words'
    ],
    keywordDensity: density,
    readability: {
      score: 65,
      gradeLevel: '10th-12th grade'
    }
  }
}