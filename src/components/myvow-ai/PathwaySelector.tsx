'use client'

import React from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Compass, Shield, HeartHandshake, Home, ArrowRight, MessagesSquare, Sunrise } from 'lucide-react'

const pathways = [
  {
    id: 'First 72 Hours After Discovery',
    title: 'The First 72 Hours',
    description: 'Immediate stabilization after discovering betrayal. Finding your anchor in Christ.',
    icon: Shield,
    color: 'text-rose-600',
    bg: 'bg-rose-100'
  },
  {
    id: 'Boundary Setting & Communication',
    title: 'Boundaries & Communication',
    description: 'Establishing safe physical and emotional boundaries while protecting your peace.',
    icon: Compass,
    color: 'text-plum-800',
    bg: 'bg-rose-100'
  },
  {
    id: 'Rebuilding Trust',
    title: 'Rebuilding Trust',
    description: 'For husbands who have shown the fruit of repentance. Taking small steps forward.',
    icon: HeartHandshake,
    color: 'text-emerald-600',
    bg: 'bg-emerald-100'
  },
  {
    id: 'Navigating Separation',
    title: 'Navigating Separation',
    description: 'Guidance for physical or emotional separation when safety or repentance is absent.',
    icon: Home,
    color: 'text-plum-800',
    bg: 'bg-plum-100'
  },
  {
    id: 'Communication Repair',
    title: 'Communication Repair',
    description: 'Rebuilding safe, honest conversation after months or years of silence, contempt, or defensiveness.',
    icon: MessagesSquare,
    color: 'text-sky-600',
    bg: 'bg-sky-100'
  },
  {
    id: 'After the Storm',
    title: 'After the Storm',
    description: 'Life after restoration begins: guarding the peace, integrating what you learned, and walking forward.',
    icon: Sunrise,
    color: 'text-rose-400',
    bg: 'bg-rose-100'
  }
]

export function PathwaySelector({ onSelectPathway }: { onSelectPathway: (id: string) => void }) {
  return (
    <div className="max-w-4xl mx-auto py-12 px-4">
      <div className="text-center mb-10">
        <h2 className="text-3xl font-bold text-slate-800">Choose Your Pathway</h2>
        <p className="text-slate-600 mt-2 text-lg">Select a 7-day guided journey to frame our daily conversations.</p>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        {pathways.map((pathway) => (
          <Card key={pathway.id} className="hover:border-rose-300 transition-colors cursor-pointer" onClick={() => onSelectPathway(pathway.id)}>
            <CardHeader>
              <div className="flex items-center gap-4">
                <div className={`p-3 rounded-xl ${pathway.bg}`}>
                  <pathway.icon className={`w-6 h-6 ${pathway.color}`} />
                </div>
                <div>
                  <CardTitle className="text-xl text-slate-800">{pathway.title}</CardTitle>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <CardDescription className="text-slate-600 text-base mb-6">
                {pathway.description}
              </CardDescription>
              <div className="flex justify-end">
                <Button variant="ghost" className="text-rose-600 hover:text-rose-700 hover:bg-rose-50">
                  Begin Journey <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
