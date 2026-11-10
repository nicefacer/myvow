'use client'

import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Sparkles, Send, Copy, ThumbsUp, ThumbsDown, Share2, FileEdit, CheckCircle2, Loader2 } from 'lucide-react'
import { useToast } from '@/components/ui/use-toast'
import ReactMarkdown from 'react-markdown'

interface Message {
  id: string
  role: 'user' | 'ai'
  content: string
}

interface AICreatorProps {
  contentType: 'blog' | 'programs' | 'events' | 'shop'
  onSubmit: (content: string, title: string) => void
}

export function AICreator({ contentType, onSubmit }: AICreatorProps) {
  const [messages, setMessages] = useState<Message[]>([
    { id: '1', role: 'ai', content: `Hello! I'm ChatRestore. How can I help you brainstorm your next ${contentType.slice(0, -1)} today?` }
  ])
  const [input, setInput] = useState('')
  const [editorContent, setEditorContent] = useState('')
  const [editorTitle, setEditorTitle] = useState('')
  const [isTyping, setIsTyping] = useState(false)
  const { toast } = useToast()

  const handleSendMessage = () => {
    if (!input.trim()) return
    const newMsg: Message = { id: Date.now().toString(), role: 'user', content: input }
    setMessages(prev => [...prev, newMsg])
    setInput('')
    setIsTyping(true)

    // Simulate AI response
    setTimeout(() => {
      setMessages(prev => [
        ...prev, 
        { id: (Date.now()+1).toString(), role: 'ai', content: `Here is a drafted section for your ${contentType.slice(0, -1)}:\n\n### The Importance of Spiritual Wellness\n\nSpiritual wellness is a key pillar of living a fulfilled life. When we align our daily actions with our deeper values, we create a sense of harmony that radiates outward to our community.\n\n*Feel free to copy this directly into your editor.*` }
      ])
      setIsTyping(false)
    }, 1500)
  }

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text)
    toast({ title: 'Copied to clipboard', description: 'You can now paste this into your editor.' })
  }

  const handleAction = (action: string) => {
    toast({ title: `Action Recorded`, description: `Thanks for the feedback (${action})!` })
  }

  const handleSubmit = () => {
    if (!editorTitle || !editorContent) {
      toast({ title: 'Error', description: 'Please provide both a title and content before submitting.', variant: 'destructive' })
      return
    }
    onSubmit(editorContent, editorTitle)
  }

  return (
    <div className="flex flex-col lg:flex-row gap-6 lg:h-[calc(100dvh-8rem)]">
      {/* Left: Chat Interface */}
      <Card className="flex-1 flex flex-col h-[70dvh] lg:h-full overflow-hidden shadow-md border-plum-100">
        <CardHeader className="bg-plum-50/50 border-b pb-4">
          <CardTitle className="flex items-center gap-2 text-plum-950">
            <Sparkles className="w-5 h-5 text-plum-600" /> ChatRestore Assistant
          </CardTitle>
        </CardHeader>
        <CardContent className="flex-1 p-0 overflow-hidden flex flex-col">
          <ScrollArea className="flex-1 p-4">
            <div className="space-y-6">
              {messages.map(msg => (
                <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] rounded-2xl p-4 ${msg.role === 'user' ? 'bg-plum-800 text-white' : 'bg-white border border-gray-200 shadow-sm text-gray-800'}`}>
                    <div className="prose prose-sm max-w-none">
                      <ReactMarkdown>{msg.content}</ReactMarkdown>
                    </div>
                    {msg.role === 'ai' && msg.id !== '1' && (
                      <div className="flex items-center gap-2 mt-4 pt-3 border-t border-gray-100 text-gray-500">
                        <button onClick={() => handleCopy(msg.content)} className="p-1.5 hover:bg-gray-100 rounded-md transition-colors" title="Copy">
                          <Copy className="w-4 h-4" />
                        </button>
                        <button onClick={() => handleAction('thumbs_up')} className="p-1.5 hover:bg-gray-100 rounded-md transition-colors" title="Helpful">
                          <ThumbsUp className="w-4 h-4" />
                        </button>
                        <button onClick={() => handleAction('thumbs_down')} className="p-1.5 hover:bg-gray-100 rounded-md transition-colors" title="Not Helpful">
                          <ThumbsDown className="w-4 h-4" />
                        </button>
                        <button onClick={() => handleAction('share')} className="p-1.5 hover:bg-gray-100 rounded-md transition-colors" title="Share">
                          <Share2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {isTyping && (
                <div className="flex justify-start">
                  <div className="bg-gray-100 rounded-2xl p-4 text-gray-500 flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> Thinking...
                  </div>
                </div>
              )}
            </div>
          </ScrollArea>
          <div className="p-4 bg-white border-t">
            <form onSubmit={e => { e.preventDefault(); handleSendMessage(); }} className="flex gap-2">
              <Input 
                value={input} 
                onChange={e => setInput(e.target.value)} 
                placeholder="Ask for ideas, outlines, or drafted paragraphs..."
                aria-label="Message the AI writing assistant"
                className="flex-1"
              />
              <Button type="submit" size="icon" aria-label="Send message" className="bg-plum-800 hover:bg-plum-900">
                <Send className="w-4 h-4" aria-hidden="true" />
              </Button>
            </form>
          </div>
        </CardContent>
      </Card>

      {/* Right: Rich Text Editor */}
      <Card className="flex-1 flex flex-col min-h-[60dvh] lg:h-full overflow-hidden shadow-md">
        <CardHeader className="bg-slate-50 border-b pb-4">
          <CardTitle className="flex items-center gap-2 text-slate-900">
            <FileEdit className="w-5 h-5 text-slate-500" /> Content Editor
          </CardTitle>
        </CardHeader>
        <CardContent className="flex-1 flex flex-col p-4 gap-4">
          <label className="block">
            <span className="block text-sm font-medium text-gray-700 mb-1">Title</span>
            <Input 
              value={editorTitle} 
              onChange={e => setEditorTitle(e.target.value)} 
              placeholder={`Enter a title for your ${contentType.slice(0, -1)}...`} 
            />
          </label>
          <label className="flex-1 flex flex-col">
            <span className="block text-sm font-medium text-gray-700 mb-1">Body Content</span>
            <Textarea
              className="flex-1 resize-none p-4 font-mono text-sm leading-relaxed"
              value={editorContent}
              onChange={e => setEditorContent(e.target.value)}
              placeholder="Paste generated content here and refine it before submitting..."
            />
          </label>
        </CardContent>
        <CardFooter className="bg-slate-50 border-t p-4 flex justify-end gap-3">
          <Button variant="outline" onClick={() => { setEditorContent(''); setEditorTitle(''); }}>Clear</Button>
          <Button onClick={handleSubmit} className="bg-emerald-600 hover:bg-emerald-700">
            <CheckCircle2 className="w-4 h-4 mr-2" /> Submit for Approval
          </Button>
        </CardFooter>
      </Card>
    </div>
  )
}
