import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CalendarCheck, CalendarDays, Dumbbell, FileText, Images, Library, Medal, Trophy, Users, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { fmtDate, TYPE_LABEL } from '../lib/format';
import type { ApplicationSummary, Overview, Paged, User, SportSummary, MySportsProfile, AthleteGymView, GymAthleteRow, LibraryExercise } from '../lib/types';
import { ErrorNote, Loading } from './ui';

type Action = [string, string, LucideIcon];
const actions: Record<User['role'], Action[]> = {
  DIRECTOR: [['Review applications','/applications?status=SUBMITTED',FileText]],
  HOD: [['View reports','/reports',FileText]],
  COACH: [['New session','/sessions/new',CalendarDays], ['My teams','/sports',Users], ['Team OD','/competitions',Medal], ['Applications','/applications',FileText], ['Reports','/reports',CalendarCheck]],
  STUDENT: [['New application','/applications/new',FileText], ['My sports','/my-sports',Trophy], ['My gym','/my-gym',Dumbbell], ['Applications','/applications',FileText], ['Gallery','/gallery',Images]],
  GYM_TRAINER: [['Find an athlete','/gym',Users], ['My athletes','/gym?mine=1',Users], ['Exercise library','/gym/exercises',Library], ['Reports','/reports',FileText], ['Gallery','/gallery',Images]],
};

function Shortcuts({role, links}: {role: User['role']; links: Action[]}) {
  const student = role === 'STUDENT';
  const trainer = role === 'GYM_TRAINER';
  const sports = useQuery({queryKey:['sports'], enabled: role === 'COACH',
    queryFn:()=>api<{items:SportSummary[]}>('/sports')});
  const profile = useQuery({queryKey:['my-sports'], enabled:student, queryFn:()=>api<MySportsProfile>('/me/sports')});
  const gym = useQuery({queryKey:['gym','me'], enabled:student, queryFn:()=>api<AthleteGymView>('/me/gym')});
  const athletes = useQuery({queryKey:['gym','athletes',{q:'', mine:true, page:1}], enabled:trainer,
    queryFn:()=>api<Paged<GymAthleteRow>>('/gym/athletes',{query:{mine:'true',page:1,pageSize:20}})});
  const exercises = useQuery({queryKey:['gym','exercises',{q:'',archived:false}], enabled:trainer,
    queryFn:()=>api<{items:LibraryExercise[]}>('/gym/exercises',{query:{includeArchived:'false'}})});
  const captions: Record<string,string> = {
    '/sports': sports.data ? sports.data.items.length + ' assigned sports' : 'Team rosters',
    '/competitions': 'Select a competition',
    '/my-sports': profile.data ? profile.data.enrollments.filter(e=>e.status==='ACTIVE' && e.academicYear.isCurrent).length + ' active sports' : 'Training and results',
    '/my-gym': gym.data ? gym.data.plans.filter(p=>p.active).length + ' active plans' : 'Training plans',
    '/gym?mine=1': athletes.data ? athletes.data.total + ' athletes' : 'My training roster',
    '/gym/exercises': exercises.data ? exercises.data.items.length + ' exercises' : 'Browse exercises',
    '/applications': student ? 'Track requests' : 'Student requests',
    '/reports': 'View and export',
    '/gallery': 'Tournament photos',
  };
  return <div className="metric-grid">
    {links.map(([label,to,Icon])=><Link className="panel shortcut" key={to} to={to}>
      <Icon/><div><strong>{label}</strong><small>{captions[to]}</small></div><ArrowRight size={16}/>
    </Link>)}
  </div>;
}

export function Welcome({user, pending}: {user: User; pending?: number}) {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
  const [primary, ...links] = actions[user.role];
  const notes = {
    DIRECTOR: pending == null ? 'Applications and department activity' : pending === 0 ? 'No new applications to review.' : pending === 1 ? '1 application awaits your review.' : pending + ' applications await your review.',
    HOD: 'Attendance and results for your sports',
    COACH: 'Training, teams and competitions',
    STUDENT: 'Your training and applications',
    GYM_TRAINER: 'Athlete plans and gym sessions',
  };
  return <>
    <section className="welcome">
      <b>SRM IST &nbsp; / &nbsp; Kattankulathur</b>
      <h1>Good {greeting}, {user.role === 'DIRECTOR' ? 'Director' : user.fullName.split(' ')[0]}</h1>
      <p>{notes[user.role]}</p>
      <Link to={primary[1]}>{primary[0]} <ArrowRight size={18}/></Link>
    </section>
    {links.length > 0 && <Shortcuts role={user.role} links={links}/>}
  </>;
}

function Attendance({data}: {data: Overview}) {
  const [weeks, setWeeks] = useState(8);
  const values = data.weekly.slice(-weeks);
  const x = (i: number) => 45 + 440*i/Math.max(1, values.length-1);
  const y = (v: number) => 155 - 1.4*v;
  return <section className="panel graph">
    <div className="panel-title"><h2>Training attendance</h2>
      <select aria-label="Attendance period" value={weeks} onChange={e=>setWeeks(Number(e.target.value))}>
        <option value={8}>Last 8 weeks</option><option value={4}>Last 4 weeks</option>
      </select>
    </div>
    <div className="plot"><svg viewBox="0 0 500 183" className="w-full" role="img" aria-label={values.map(v=>fmtDate(v.weekStart)+' '+(v.rate===null?'No data':v.rate+'%')).join(', ')}>
      <defs><linearGradient id="area" x2="0" y2="1"><stop stopColor="#448cff" stopOpacity=".55"/><stop offset="1" stopColor="#448cff" stopOpacity=".04"/></linearGradient></defs>
      {[0,25,50,75,100].map(v=><g key={v}><text x="36" y={y(v)+4} textAnchor="end">{v}%</text><path d={'M45 '+y(v)+'h440'} stroke="#dae3f2"/></g>)}
      <path d={'M45 '+y(data.threshold)+'h440'} stroke="#c26a34" strokeDasharray="4 5"><title>{data.threshold}% threshold</title></path>
      {values.map(({weekStart,rate,sessions},i)=>{
        const prev=values[i-1]?.rate;
        const segment = rate!=null && prev!=null ? 'M'+x(i-1)+' '+y(prev)+' L'+x(i)+' '+y(rate) : '';
        return <g key={weekStart}>
          <title>{fmtDate(weekStart)} · {sessions} sessions · {rate==null?'No attendance':rate+'%'}</title>
          <path d={'M'+x(i)+' 15V155'} stroke="#e1e8f5" />
          {segment && <><path d={segment+' V155 H'+x(i-1)+' Z'} fill="url(#area)"/><path d={segment} stroke="#0759ff" strokeWidth="3"/></>}
          <text textAnchor="middle" x={x(i)} y="176">{fmtDate(weekStart).slice(0,6)}</text>
          {rate!==null && <circle cx={x(i)} cy={y(rate)} r="4" fill="white" stroke="#0759ff" strokeWidth="2"/>}
        </g>;
      })}
    </svg>
    {!values.some(v=>v.rate!==null) && <span>No attendance recorded for this period.</span>}
    </div>
  </section>;
}

export function Snapshot() {
  const {data:d} = useQuery({queryKey:['overview'], queryFn:()=>api<Overview>('/dashboard/overview')});
  if (!d?.year) return null;
  const k = d.kpis;
  const stats: [string,string | number,LucideIcon,string][] = [
    ['Active athletes', k.activeAthletes, Users, '/sports'], ['Sports', k.sports, Trophy, '/sports'],
    ['Attendance', k.attendanceRate30d===null?'–':k.attendanceRate30d+'%', CalendarCheck, '/reports'],
    ['Medals won', k.medals.total, Medal, '/intelligence'],
  ];
  return <>
    <div className="metric-grid">
      {stats.map(([label,value,Icon,to])=><Link to={to} key={label} className="panel metric">
        <Icon/><div><strong>{label}</strong><b>{value.toLocaleString('en-IN')}</b></div>
        <svg className="mini-lanes" viewBox="0 0 90 44" fill="none" aria-hidden="true">
          {[0,8,16].map(a=><path key={a} d="M0 26C42 26 42 2 90 2" transform={'translate(0 '+a+')'} stroke="currentColor" strokeWidth="2" opacity={1-a/21}/>)}
        </svg>
      </Link>)}
    </div>
    <div className="highlights">
      <Attendance data={d}/>
      <section className="panel fixtures">
        <div className="panel-title"><h2>Upcoming competitions</h2><Link aria-label="All competitions" to="/competitions"><ArrowRight size={19}/></Link></div>
        {d.upcomingCompetitions.length===0 && <div className="empty-fixtures">
          <CalendarDays size={32}/><strong>No competitions scheduled</strong>
          <Link to={d.isDirector ? '/competitions/new' : '/competitions'}>{d.isDirector ? 'Create competition' : 'View competitions'} →</Link>
        </div>}
        {d.upcomingCompetitions.slice(0,3).map(c=>{
          const image = /cricket/i.test(c.sport)?'top':/basket/i.test(c.sport)?'bottom':/athlet|track/i.test(c.sport)?'center':'';
          return <Link className="fixture" to={'/competitions/'+c.id} key={c.id}>
            {image ? <span className="sport-photo" style={{backgroundPosition:'center '+image}}/> : <span className="sport-photo fallback"><Trophy size={19}/></span>}
            <strong>{c.name}</strong><time><CalendarDays size={15}/>{fmtDate(c.startDate)}</time>
          </Link>;
        })}
      </section>
    </div>
  </>;
}

export function PendingTable() {
  const q = useQuery({queryKey:['recent','Waiting for your decision',{status:'SUBMITTED',pageSize:5}],
    queryFn:()=>api<Paged<ApplicationSummary>>('/applications',{query:{status:'SUBMITTED',pageSize:5}})});
  return <section className="panel pending">
    <div className="panel-title"><h2>Pending applications</h2><Link to="/applications?status=SUBMITTED">View all <ArrowRight size={16}/></Link></div>
    {q.isLoading ? <Loading/> : q.error ? <ErrorNote error={q.error}/> : !q.data?.items.length ? <div className="empty-review"><CalendarCheck size={24}/>No new applications waiting for review.</div> :
      <div className="overflow-x-auto"><table className="w-full text-left">
        <thead><tr>{['Student','Subject','Request type','Date applied','Status','Action'].map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{q.data.items.map(a=><tr key={a.id}>
          <td><div className="flex items-center gap-2"><span className="avatar">{a.student.user.fullName[0]}</span>
            <div><strong>{a.student.user.fullName}</strong><small className="block">{a.student.registerNo}</small></div></div></td>
          <td>{a.subject}</td><td>{TYPE_LABEL[a.type]}</td><td>{fmtDate(a.submittedAt)}</td>
          <td><span className="rounded-full bg-whistle-soft px-3 py-1 text-xs font-bold text-whistle-ink">Pending</span></td>
          <td><Link to={'/applications/'+a.id}>Review →</Link></td>
        </tr>)}</tbody>
      </table></div>}
  </section>;
}
