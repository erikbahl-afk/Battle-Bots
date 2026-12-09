import type { TeamId, TeamInfo } from './types';

export const TEAMS: Record<TeamId, TeamInfo> = {
  KOR: { id: 'KOR', country: 'South Korea', teamName: 'Team South Korea', color: '#22d3ee', accent: '#e11d48' },
  JPN: { id: 'JPN', country: 'Japan', teamName: 'Team Japan', color: '#ef4444', accent: '#f8fafc' },
  GER: { id: 'GER', country: 'Germany', teamName: 'Team Germany', color: '#facc15', accent: '#111827' },
  USA: { id: 'USA', country: 'USA', teamName: 'Team USA', color: '#e5e7eb', accent: '#3b82f6' },
  FRA: { id: 'FRA', country: 'France', teamName: 'Team France', color: '#6366f1', accent: '#f8fafc' },
  BRA: { id: 'BRA', country: 'Brazil', teamName: 'Team Brazil', color: '#22c55e', accent: '#fde047' },
};

export const TEAM_LIST: TeamInfo[] = [TEAMS.KOR, TEAMS.JPN, TEAMS.GER, TEAMS.USA, TEAMS.FRA, TEAMS.BRA];
