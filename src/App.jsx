import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, CalendarDays, ChartNoAxesCombined, Check, ChevronDown,
  Clock3, Coffee, CreditCard, LogOut, Plus, Search, Settings2, Trash2, Users,
  Wallet, X, UserRound, CalendarClock, CircleDollarSign, MoreHorizontal
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from './lib/supabase';

const ruMonth = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' });
const ruDay = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', weekday: 'short' });
const money = (value) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(value || 0));
const dateKey = (date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
const firstOfMonth = (date) => new Date(date.getFullYear(), date.getMonth(), 1);
const monthDays = (date) => new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();

function App() {
  const [session, setSession] = useState(null);
  const createLock = useRef(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [pinAuthenticated, setPinAuthenticated] = useState(false);
  const [authMode, setAuthMode] = useState('login');
  const [teamCode, setTeamCode] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [pin, setPin] = useState('');
  const [ownerPin, setOwnerPin] = useState('');
  const [legacyWorkspace, setLegacyWorkspace] = useState(null);
  const [workspaceName, setWorkspaceName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [workspace, setWorkspace] = useState(null);
  const [workspaceRole, setWorkspaceRole] = useState(null);
  const [joinCode, setJoinCode] = useState('');
  const [joinName, setJoinName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [staff, setStaff] = useState([]);
  const [members, setMembers] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [payouts, setPayouts] = useState([]);
  const [month, setMonth] = useState(firstOfMonth(new Date()));
  const [selectedDate, setSelectedDate] = useState(dateKey(new Date()));
  const [hoursInput, setHoursInput] = useState('8');
  const [shiftNote, setShiftNote] = useState('');
  const [view, setView] = useState('calendar');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [modalStaff, setModalStaff] = useState(null);
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffRate, setNewStaffRate] = useState('');
  const [payoutStaff, setPayoutStaff] = useState('');
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutNote, setPayoutNote] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!supabase) { setAuthLoading(false); return undefined; }
    let alive = true;
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!alive) return;
      setSession(nextSession);
      if (!nextSession) { setPinAuthenticated(false); setWorkspace(null); setLegacyWorkspace(null); }
    });
    (async () => {
      const { data, error } = await supabase.auth.getSession();
      if (error) {
        if (alive) { setMessage('Не удалось открыть сессию: ' + error.message); setAuthLoading(false); }
        return;
      }
      let currentSession = data.session;
      if (!currentSession) {
        const { data: anonymous, error: anonymousError } = await supabase.auth.signInAnonymously();
        if (!alive) return;
        if (anonymousError) {
          setMessage('Не удалось создать анонимную сессию. Проверь Anonymous Sign-Ins в Supabase: ' + anonymousError.message);
          setAuthLoading(false);
          return;
        }
        currentSession = anonymous.session;
      }
      if (!alive) return;
      setSession(currentSession);
      // Совместимость с уже созданной командой: если текущая сессия — её создатель,
      // разрешаем один раз установить PIN без потери существующей команды.
      const { data: owned, error: ownedError } = await supabase.from('coffee_workspaces')
        .select('id,name').eq('owner_user_id', currentSession.user.id)
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (!ownedError && owned) {
        const { data: member } = await supabase.from('coffee_members').select('role')
          .eq('workspace_id', owned.id).eq('user_id', currentSession.user.id).maybeSingle();
        if (member?.role === 'owner') {
          const { data: hasPin, error: pinCheckError } = await supabase.rpc('coffee_has_pin', { p_workspace_id: owned.id });
          if (pinCheckError) setMessage('Не удалось проверить PIN команды: ' + pinCheckError.message);
          else if (hasPin === false) setLegacyWorkspace(owned);
        }
      }
      setAuthLoading(false);
    })();
    return () => { alive = false; listener.subscription.unsubscribe(); };
  }, []);

  const loadWorkspace = useCallback(async () => {
    if (!session?.user || !pinAuthenticated) return;
    setBusy(true);
    setMessage('');
    const { data: workspaces, error } = await supabase
      .from('coffee_workspaces').select('*').order('created_at', { ascending: true }).limit(1);
    if (error) {
      setMessage('Не удалось загрузить рабочее пространство: ' + error.message);
      setBusy(false);
      return;
    }
    const current = workspaces?.[0] || null;
    setWorkspace(current);
    if (!current) {
      setStaff([]); setShifts([]); setPayouts([]); setMembers([]);
      setBusy(false);
      return;
    }
    const [staffRes, shiftRes, payoutRes, memberRes, membersRes] = await Promise.all([
      supabase.from('coffee_staff').select('*').eq('workspace_id', current.id).order('name'),
      supabase.from('coffee_shifts').select('*').eq('workspace_id', current.id).order('shift_date', { ascending: false }),
      supabase.from('coffee_payouts').select('*').eq('workspace_id', current.id).order('paid_at', { ascending: false }),
      supabase.from('coffee_members').select('role').eq('workspace_id', current.id).eq('user_id', session.user.id).maybeSingle(),
      supabase.from('coffee_members').select('user_id,role,is_active').eq('workspace_id', current.id)
    ]);
    const firstError = staffRes.error || shiftRes.error || payoutRes.error || memberRes.error || membersRes.error;
    if (firstError) setMessage('Ошибка загрузки данных: ' + firstError.message);
    const memberRows = membersRes.data || [];
    const rolesByUser = new Map(memberRows.map((member) => [member.user_id, member]));
    setMembers(memberRows);
    setStaff((staffRes.data || []).map((person) => ({
      ...person,
      role: rolesByUser.get(person.user_id)?.role || 'employee',
      memberActive: rolesByUser.get(person.user_id)?.is_active ?? person.is_active
    })));
    setShifts(shiftRes.data || []);
    setPayouts(payoutRes.data || []);
    setWorkspaceRole(memberRes.data?.role || 'employee');
    setBusy(false);
  }, [session, pinAuthenticated]);

  useEffect(() => { if (pinAuthenticated) loadWorkspace(); }, [loadWorkspace, pinAuthenticated]);

  async function ensureAnonymousSession() {
    if (session?.user) return session;
    const { data, error } = await supabase.auth.signInAnonymously();
    if (error) throw error;
    setSession(data.session);
    return data.session;
  }

  async function loginByPin(event) {
    event.preventDefault();
    if (!/^\d{4}$/.test(pin) || !teamCode.trim() || !displayName.trim()) {
      setMessage('Введи код команды, имя и PIN из четырёх цифр.');
      return;
    }
    setBusy(true); setMessage('');
    try {
      await ensureAnonymousSession();
      const { error } = await supabase.rpc('coffee_login_by_pin', {
        p_code: teamCode.trim().toUpperCase(), p_display_name: displayName.trim(), p_pin: pin
      });
      if (error) throw error;
      setPin('');
      setLegacyWorkspace(null);
      setPinAuthenticated(true);
      setMessage('Вход выполнен.');
    } catch (error) {
      setMessage(error.message || 'Не удалось войти. Проверь код, имя и PIN.');
    } finally { setBusy(false); }
  }

  async function setupLegacyOwnerPin(event) {
    event.preventDefault();
    if (!/^\d{4}$/.test(ownerPin) || !ownerName.trim()) {
      setMessage('Укажи своё имя и PIN из четырёх цифр.');
      return;
    }
    setBusy(true); setMessage('');
    const { error } = await supabase.rpc('coffee_setup_owner', {
      p_workspace_id: legacyWorkspace.id, p_display_name: ownerName.trim(), p_pin: ownerPin
    });
    if (error) setMessage('Не удалось установить PIN: ' + error.message);
    else {
      setOwnerPin('');
      setPinAuthenticated(true);
      setMessage('PIN создателя установлен. Теперь вход будет только по PIN.');
    }
    setBusy(false);
  }

  async function createWorkspace(event) {
    event.preventDefault();
    if (createLock.current) return;
    createLock.current = true;
    if (!workspaceName.trim() || !ownerName.trim() || !/^\d{4}$/.test(ownerPin)) {
      setMessage('Заполни название, имя создателя и PIN из четырёх цифр.');
      return;
    }
    setBusy(true); setMessage('');
    try {
      const activeSession = await ensureAnonymousSession();
      const { data: created, error } = await supabase.from('coffee_workspaces').insert({
        name: workspaceName.trim(), owner_user_id: activeSession.user.id
      }).select('id').single();
      if (error) throw error;
      const { error: memberError } = await supabase.from('coffee_members').upsert({
        workspace_id: created.id, user_id: activeSession.user.id, role: 'owner', is_active: true
      }, { onConflict: 'workspace_id,user_id', ignoreDuplicates: true });
      if (memberError) throw memberError;
      const { error: pinError } = await supabase.rpc('coffee_setup_owner', {
        p_workspace_id: created.id, p_display_name: ownerName.trim(), p_pin: ownerPin
      });
      if (pinError) throw pinError;
      setWorkspaceName(''); setOwnerPin(''); setPinAuthenticated(true);
      setMessage('Команда создана. PIN создателя сохранён.');
    } catch (error) { setMessage(error.message || 'Не удалось создать команду.'); }
    finally { setBusy(false); createLock.current = false; }
  }

  async function joinWorkspace(event) {
    event.preventDefault();
    if (!/^\d{4}$/.test(pin) || !joinCode.trim() || !joinName.trim()) {
      setMessage('Введи код команды, имя и PIN из четырёх цифр.');
      return;
    }
    setBusy(true); setMessage('');
    try {
      await ensureAnonymousSession();
      const { error } = await supabase.rpc('coffee_join_by_team_code', {
        p_code: joinCode.trim().toUpperCase(), p_display_name: joinName.trim(), p_pin: pin
      });
      if (error) throw error;
      setPin(''); setJoinCode(''); setJoinName('');
      setPinAuthenticated(true);
      setMessage('Ты подключён к команде. PIN сохранён для следующих входов.');
    } catch (error) { setMessage(error.message || 'Не удалось подключиться к команде.'); }
    finally { setBusy(false); }
  }

  async function changeMemberRole(person, nextRole) {
    if (workspaceRole !== 'owner' || !person.user_id || !['employee', 'manager'].includes(nextRole)) return;
    setBusy(true); setMessage('');
    const { error } = await supabase.rpc('coffee_set_member_role', { p_staff_id: person.id, p_role: nextRole });
    if (error) setMessage('Не удалось изменить права: ' + error.message);
    else { setMessage(nextRole === 'manager' ? 'Сотрудник назначен администратором.' : 'Права администратора сняты.'); setModalStaff(null); await loadWorkspace(); }
    setBusy(false);
  }

  async function transferCreator(person) {
    if (workspaceRole !== 'owner' || person.role !== 'manager' || !person.user_id) return;
    if (!window.confirm(`Передать права создателя сотруднику «${person.name}»? После передачи у тебя останутся права администратора, но назначать администраторов и передавать создателя сможет только новый создатель.`)) return;
    setBusy(true); setMessage('');
    const { error } = await supabase.rpc('coffee_transfer_creator', {
      p_workspace_id: workspace.id,
      p_new_owner_user_id: person.user_id
    });
    if (error) setMessage('Передача создателя не выполнена: ' + error.message);
    else { setMessage(`Создателем команды теперь является ${person.name}. Ты остался администратором.`); setModalStaff(null); await loadWorkspace(); }
    setBusy(false);
  }

  async function createInvite() {
    if (!workspace?.access_code) { setMessage('Код команды пока недоступен. Обнови данные.'); return; }
    setInviteCode(workspace.access_code);
    setMessage('Это постоянный код команды. Сотрудник вводит его вместе со своим именем и PIN.');
  }

  async function copyInvite() {
    try { await navigator.clipboard.writeText(inviteCode); setMessage('Код приглашения скопирован. Передай его сотруднику.'); }
    catch { setMessage('Не удалось скопировать автоматически. Выдели код и скопируй вручную.'); }
  }

  async function addStaff(event) {
    event.preventDefault();
    if (!newStaffName.trim() || !workspace) return;
    setBusy(true); setMessage('');
    const { error } = await supabase.from('coffee_staff').insert({
      workspace_id: workspace.id,
      name: newStaffName.trim(),
      hourly_rate: Number(newStaffRate || 0)
    });
    if (error) setMessage(error.message);
    else { setNewStaffName(''); setNewStaffRate(''); await loadWorkspace(); }
    setBusy(false);
  }

  async function addShift(person) {
    if (!workspace || !selectedDate || !Number(hoursInput) || Number(hoursInput) <= 0) {
      setMessage('Укажи корректное количество часов.');
      return;
    }
    setBusy(true); setMessage('');
    const { error } = await supabase.from('coffee_shifts').insert({
      workspace_id: workspace.id,
      staff_id: person.id,
      shift_date: selectedDate,
      hours: Number(hoursInput),
      note: shiftNote.trim() || null
    });
    if (error) setMessage(error.message.includes('Daily workspace limit')
      ? 'Лимит команды на этот день — 52 часа. Сумма уже достигла предела.'
      : error.message);
    else { setShiftNote(''); await loadWorkspace(); }
    setBusy(false);
  }

  async function deleteShift(id) {
    setBusy(true);
    const { error } = await supabase.from('coffee_shifts').delete().eq('id', id);
    if (error) setMessage(error.message);
    await loadWorkspace();
    setBusy(false);
  }

  async function deactivateStaff(person) {
    if (!window.confirm('Деактивировать сотрудника? Его доступ к команде будет закрыт, история смен и выплат сохранится.')) return;
    setBusy(true); setMessage('');
    if (person.user_id) {
      const { error: memberError } = await supabase.from('coffee_members')
        .update({ is_active: false })
        .eq('workspace_id', workspace.id)
        .eq('user_id', person.user_id);
      if (memberError) {
        setMessage('Не удалось закрыть доступ сотруднику: ' + memberError.message);
        setBusy(false);
        return;
      }
    }
    const { error } = await supabase.from('coffee_staff').update({ is_active: false }).eq('id', person.id);
    if (error) setMessage(error.message);
    setModalStaff(null);
    await loadWorkspace();
    setBusy(false);
  }

  async function updateStaffRate(person, nextRate) {
    if (!Number.isFinite(nextRate) || nextRate < 0) { setMessage('Ставка не может быть отрицательной.'); return; }
    setBusy(true); setMessage('');
    const { error } = await supabase.from('coffee_staff').update({ hourly_rate: nextRate, updated_at: new Date().toISOString() }).eq('id', person.id);
    if (error) setMessage(error.message);
    else setModalStaff({ ...person, hourly_rate: nextRate });
    await loadWorkspace();
    setBusy(false);
  }

  async function addPayout(event) {
    event.preventDefault();
    if (!payoutStaff || !(Number(payoutAmount) > 0)) return;
    setBusy(true); setMessage('');
    const { error } = await supabase.from('coffee_payouts').insert({
      workspace_id: workspace.id,
      staff_id: payoutStaff,
      amount: Number(payoutAmount),
      period_month: dateKey(firstOfMonth(month)),
      note: payoutNote.trim() || null
    });
    if (error) setMessage(error.message);
    else { setPayoutAmount(''); setPayoutNote(''); await loadWorkspace(); }
    setBusy(false);
  }

  async function signOut() {
    setBusy(true);
    setPinAuthenticated(false); setWorkspace(null); setLegacyWorkspace(null); setMessage('');
    await supabase.auth.signOut();
    const { data, error } = await supabase.auth.signInAnonymously();
    if (error) setMessage('Не удалось завершить сеанс: ' + error.message);
    else setSession(data.session);
    setBusy(false);
  }

  function changeMonth(delta) {
    const next = new Date(month.getFullYear(), month.getMonth() + delta, 1);
    setMonth(next);
    setSelectedDate(dateKey(next));
  }

  const activeStaff = useMemo(() => staff.filter((person) => person.is_active), [staff]);
  const monthPrefix = [month.getFullYear(), String(month.getMonth() + 1).padStart(2, '0')].join('-');
  const monthShifts = shifts.filter((shift) => shift.shift_date.startsWith(monthPrefix));
  const monthPayouts = payouts.filter((item) => item.period_month === dateKey(firstOfMonth(month)));
  const totalHours = monthShifts.reduce((sum, shift) => sum + Number(shift.hours), 0);
  const totalAccrued = monthShifts.reduce((sum, shift) => {
    return sum + Number(shift.hours) * Number(shift.hourly_rate_snapshot || 0);
  }, 0);
  const totalPaid = monthPayouts.reduce((sum, item) => sum + Number(item.amount), 0);
  const days = useMemo(() => Array.from({ length: monthDays(month) }, (_, index) => {
    const date = new Date(month.getFullYear(), month.getMonth(), index + 1);
    return { date, key: dateKey(date), shifts: monthShifts.filter((shift) => shift.shift_date === dateKey(date)) };
  }), [month, monthShifts]);
  const calendarCells = useMemo(() => {
    const mondayOffset = (new Date(month.getFullYear(), month.getMonth(), 1).getDay() + 6) % 7;
    return [...Array(mondayOffset).fill(null), ...days];
  }, [month, days]);
  const selectedShifts = monthShifts.filter((shift) => shift.shift_date === selectedDate);
  const selectedTotal = selectedShifts.reduce((sum, item) => sum + Number(item.hours), 0);
  const filteredStaff = activeStaff.filter((person) => person.name.toLowerCase().includes(search.toLowerCase()));

  function shiftFor(personId, list = monthShifts) {
    return list.filter((item) => item.staff_id === personId);
  }
  function accruedFor(personId) {
    return shiftFor(personId).reduce((sum, item) => sum + Number(item.hours) * Number(item.hourly_rate_snapshot || 0), 0);
  }
  function paidFor(personId) {
    return monthPayouts.filter((item) => item.staff_id === personId).reduce((sum, item) => sum + Number(item.amount), 0);
  }

  if (!isSupabaseConfigured) return <SetupScreen />;
  if (authLoading) return <div className="loading-screen"><div className="brand-mark"><Coffee /></div><span>Загружаем Табель…</span></div>;
  if (!session) return <div className="loading-screen">Подключаем защищённую сессию…</div>;
  if (!pinAuthenticated && legacyWorkspace) return (
    <div className="auth-page"><div className="auth-card">
      <div className="brand-mark"><Coffee /></div><span className="eyebrow">ЗАЩИТА КОМАНДЫ</span>
      <h1>Установи PIN создателя</h1>
      <p>Мы нашли твою существующую команду «{legacyWorkspace.name}». Она сохранена. Задай PIN, чтобы включить вход по PIN-коду.</p>
      <form className="stack-form" onSubmit={setupLegacyOwnerPin}>
        <label>Твоё имя<input value={ownerName} onChange={(e)=>setOwnerName(e.target.value)} maxLength={80} placeholder="Имя создателя" required /></label>
        <label>Новый PIN (4 цифры)<input type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={ownerPin} onChange={(e)=>setOwnerPin(e.target.value.replace(/\D/g,'').slice(0,4))} placeholder="••••" required /></label>
        <button className="primary-button" disabled={busy}>{busy ? 'Сохраняем…' : 'Установить PIN'}</button>
      </form>
      {message && <p className="notice">{message}</p>}
    </div></div>
  );
  if (!pinAuthenticated) return (
    <div className="auth-page"><div className="auth-card">
      <div className="brand-mark"><Coffee /></div><span className="eyebrow">УЧЁТ ДЛЯ КОФЕЙНОЙ КОМАНДЫ</span>
      <h1>Табель</h1><p>Войди по коду команды, имени и личному PIN. Почта, пароль и SMS не нужны.</p>
      <div className="auth-tabs">
        <button type="button" className={authMode === 'login' ? 'active' : ''} onClick={()=>{setAuthMode('login');setMessage('');}}>Вход</button>
        <button type="button" className={authMode === 'join' ? 'active' : ''} onClick={()=>{setAuthMode('join');setMessage('');}}>Первый вход</button>
      </div>
      {authMode !== 'create' && <form className="stack-form" onSubmit={authMode === 'join' ? joinWorkspace : loginByPin}>
        <label>Код команды<input value={authMode === 'join' ? joinCode : teamCode} onChange={(e)=>authMode === 'join' ? setJoinCode(e.target.value.toUpperCase().replace(/[^A-F0-9]/g,'').slice(0,64)) : setTeamCode(e.target.value.toUpperCase().replace(/[^A-F0-9]/g,'').slice(0,64))} placeholder="Код от управляющего" maxLength={64} required /></label>
        <label>Твоё имя<input value={authMode === 'join' ? joinName : displayName} onChange={(e)=>authMode === 'join' ? setJoinName(e.target.value) : setDisplayName(e.target.value)} maxLength={80} placeholder="Как тебя зовут" required /></label>
        <label>{authMode === 'join' ? 'Придумай PIN (4 цифры)' : 'Твой PIN'}<input type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={pin} onChange={(e)=>setPin(e.target.value.replace(/\D/g,'').slice(0,4))} placeholder="••••" required /></label>
        <button className="primary-button" disabled={busy}>{busy ? 'Проверяем…' : authMode === 'join' ? 'Подключиться и создать PIN' : 'Войти по PIN'}</button>
      </form>}
      {message && <p className="notice">{message}</p>}
      <button className="text-button auth-switch" onClick={()=>{setAuthMode(authMode === 'create' ? 'login' : 'create');setMessage('');}}> {authMode === 'create' ? 'Назад ко входу' : 'Создать новую команду'}</button>
      {authMode === 'create' && <form className="stack-form" onSubmit={createWorkspace}>
        <label>Название команды<input value={workspaceName} onChange={(e)=>setWorkspaceName(e.target.value)} placeholder="Название кофейни" required /></label>
        <label>Имя создателя<input value={ownerName} onChange={(e)=>setOwnerName(e.target.value)} placeholder="Твоё имя" required /></label>
        <label>PIN создателя (4 цифры)<input type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={ownerPin} onChange={(e)=>setOwnerPin(e.target.value.replace(/\D/g,'').slice(0,4))} placeholder="••••" required /></label>
        <button className="secondary-button" disabled={busy}>Создать команду</button>
      </form>}
    </div></div>
  );
  if (!workspace) return (
    <div className="onboarding">
      <div className="onboarding-card">
        <div className="brand-mark"><Coffee /></div>
        <span className="eyebrow">ВАША КОФЕЙНАЯ КОМАНДА</span>
        <h1>Начнём с рабочего пространства</h1>
        <p>Создай пространство кофейни. Потом добавишь сотрудников, ставки, смены и выплаты.</p>
        <form onSubmit={createWorkspace} className="stack-form">
          <label>Название кофейни или команды<input value={workspaceName} onChange={(e) => setWorkspaceName(e.target.value)} placeholder="Например, Coffee Point" required /></label>
          <label>Имя создателя<input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="Твоё имя" required /></label>
          <label>PIN создателя (4 цифры)<input type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={ownerPin} onChange={(e)=>setOwnerPin(e.target.value.replace(/\D/g,'').slice(0,4))} required /></label>
          <button className="primary-button" disabled={busy}>{busy ? 'Создаём…' : 'Создать пространство'}</button>
        </form>
        {message && <p className="notice">{message}</p>}
        <div className="join-divider"><span>ИЛИ</span></div>
        <h2 className="join-title">Вступить в команду</h2>
        <p>Введи код команды, своё имя и придумай личный PIN из четырёх цифр.</p>
        <form onSubmit={joinWorkspace} className="stack-form">
          <label>Код команды<input value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-F0-9]/g, '').slice(0, 64))} placeholder="Например, A4C91F20B7" maxLength={64} required /></label>
          <label>Твоё имя<input value={joinName} onChange={(e) => setJoinName(e.target.value)} placeholder="Введи своё имя" maxLength={80} required /></label>
          <label>Придумай PIN (4 цифры)<input type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={pin} onChange={(e)=>setPin(e.target.value.replace(/\D/g,'').slice(0,4))} required /></label>
          <button className="secondary-button" disabled={busy}>Подключиться и создать PIN</button>
        </form>
        
      </div>
    </div>
  );

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-lockup"><div className="brand-mark small"><Coffee /></div><div><strong>табель</strong><span>{workspace.name}</span></div></div>
        <div className="top-actions"><span className="sync-label">{busy ? 'Синхронизация…' : 'Общие данные команды'}</span><button className="icon-button" title="Выйти" onClick={signOut}><LogOut size={18} /></button></div>
      </header>

      <main className="main-content">
        <section className="welcome-row">
          <div><span className="eyebrow">РАБОЧЕЕ ПРОСТРАНСТВО</span><h1>{view === 'calendar' ? 'Смены и часы' : view === 'team' ? 'Команда' : view === 'payouts' ? 'Выплаты' : 'Статистика'}</h1></div>
          <div className="month-switcher"><button className="icon-button" onClick={() => changeMonth(-1)}><ArrowLeft size={18} /></button><strong>{ruMonth.format(month)}</strong><button className="icon-button" onClick={() => changeMonth(1)}><ArrowRight size={18} /></button></div>
        </section>

        <section className="metric-grid">
          <Metric icon={<Clock3 />} label="Часы за месяц" value={money(totalHours)} suffix="ч" />
          <Metric icon={<CircleDollarSign />} label="Начислено" value={money(totalAccrued)} suffix="₽" />
          <Metric icon={<Wallet />} label="Выплачено" value={money(totalPaid)} suffix="₽" />
          <Metric icon={<Users />} label="В команде" value={activeStaff.length} suffix="чел." />
        </section>

        {message && <div className="notice"><span>{message}</span><button onClick={() => setMessage('')}><X size={16} /></button></div>}

        <nav className="tabs">
          <Tab active={view === 'calendar'} onClick={() => setView('calendar')} icon={<CalendarDays />} label="Календарь" />
          <Tab active={view === 'payouts'} onClick={() => setView('payouts')} icon={<CreditCard />} label="Выплаты" />
          <Tab active={view === 'team'} onClick={() => setView('team')} icon={<Users />} label="Сотрудники" />
          <Tab active={view === 'stats'} onClick={() => setView('stats')} icon={<ChartNoAxesCombined />} label="Статистика" />
        </nav>

        {view === 'calendar' && (
          <div className="content-grid">
            <section className="panel calendar-panel">
              <div className="panel-heading"><div><h2>Календарь смен</h2><p>Выбери день, затем сотрудника — часы добавятся в табель.</p></div><span className="soft-tag">{days.length} дней</span></div>
              <div className="calendar-days">
                {calendarCells.map((cell, cellIndex) => {
                  if (!cell) return <div className="day-empty" key={"empty-" + cellIndex} />;
                  const { date, key, shifts: dayShifts } = cell;
                  const sum = dayShifts.reduce((total, item) => total + Number(item.hours), 0);
                  return <button key={key} className={'day-tile ' + (selectedDate === key ? 'selected' : '') + (key === dateKey(new Date()) ? ' today' : '')} onClick={() => setSelectedDate(key)}>
                    <span className="day-week">{new Intl.DateTimeFormat('ru-RU', { weekday: 'short' }).format(date)}</span><strong>{date.getDate()}</strong><span className="day-total">{sum ? money(sum) + ' ч' : '—'}</span>{sum > 0 && <span className="day-dot" />}
                  </button>;
                })}
              </div>
              <div className="selected-day-card">
                <div className="selected-day-heading"><div><span className="eyebrow">ВЫБРАННЫЙ ДЕНЬ</span><h3>{ruDay.format(new Date(selectedDate + 'T12:00:00'))}</h3></div><span className="hours-counter">{money(selectedTotal)} / 52 ч</span></div>
                <div className="quick-entry">
                  <label>Часов<input type="number" min="0.25" max="52" step="0.25" value={hoursInput} onChange={(e) => setHoursInput(e.target.value)} /></label>
                  <label className="note-input">Заметка к смене<input value={shiftNote} onChange={(e) => setShiftNote(e.target.value)} placeholder="Например, подмена" /></label>
                </div>
                <div className="assign-label">Добавить смену сотруднику</div>
                <div className="staff-chips">
                  {workspaceRole === 'employee' ? <span className="muted">Тебе доступен просмотр только собственных смен.</span> : activeStaff.length ? activeStaff.map((person) => <button key={person.id} disabled={busy || selectedTotal >= 52} className="staff-chip" onClick={() => addShift(person)}><Plus size={15} />{person.name}</button>) : <span className="muted">Сначала добавь сотрудников во вкладке «Сотрудники».</span>}
                </div>
                {selectedShifts.length > 0 && <div className="shift-list">{selectedShifts.map((shift) => {
                  const person = staff.find((item) => item.id === shift.staff_id);
                  return <div className="shift-row" key={shift.id}><div className="avatar">{(person?.name || '?').slice(0,1).toUpperCase()}</div><div className="shift-person"><strong>{person?.name || 'Сотрудник'}</strong><span>{shift.note || 'Смена'}</span></div><strong className="shift-hours">{money(shift.hours)} ч</strong><button className="icon-button danger-quiet" onClick={() => deleteShift(shift.id)} title="Удалить смену"><Trash2 size={16} /></button></div>;
                })}</div>}
              </div>
            </section>
            <aside className="side-column">
              <section className="panel side-panel"><div className="panel-heading"><div><h2>Быстрый обзор</h2><p>Текущий месяц</p></div><CalendarClock /></div><div className="mini-stat"><span>Среднее за день</span><strong>{money(totalHours / Math.max(1, days.length))} ч</strong></div><div className="mini-stat"><span>Осталось до лимита сегодня</span><strong>{money(Math.max(0, 52 - (monthShifts.filter((s) => s.shift_date === dateKey(new Date())).reduce((n,s) => n + Number(s.hours),0))))} ч</strong></div><div className="mini-stat"><span>Остаток к выплате</span><strong>{money(Math.max(0, totalAccrued - totalPaid))} ₽</strong></div></section>
              <section className="panel side-panel"><div className="panel-heading"><div><h2>Команда</h2><p>Активные сотрудники</p></div><button className="text-button" onClick={() => setView('team')}>Все</button></div>{activeStaff.slice(0,5).map((person) => <button className="person-line" key={person.id} onClick={() => setModalStaff(person)}><div className="avatar">{person.name.slice(0,1).toUpperCase()}</div><span>{person.name}</span><ChevronDown size={15} /></button>)}{activeStaff.length === 0 && <p className="muted">Пока никого нет.</p>}</section>
            </aside>
          </div>
        )}

        {view === 'team' && (
          <section className="panel">
            <div className="panel-heading"><div><h2>Сотрудники</h2><p>Ставки, история смен и начисления. Деактивация сохраняет историю.</p></div><span className="soft-tag">{activeStaff.length} активных</span></div>
            {workspaceRole !== 'employee' && <div className="invite-panel"><div><strong>Пригласить сотрудника</strong><span>Постоянный код команды. Сотрудник вводит его, своё имя и придумывает личный PIN.</span></div><button className="secondary-button" onClick={createInvite} disabled={busy}><Plus size={16}/>Показать код команды</button>{inviteCode && <div className="invite-code"><code>{inviteCode}</code><button className="text-button" onClick={copyInvite}>Копировать</button></div>}</div>}
            {workspaceRole !== 'employee' && <form className="add-staff-form" onSubmit={addStaff}><label>Имя сотрудника<input value={newStaffName} onChange={(e) => setNewStaffName(e.target.value)} placeholder="Имя" required /></label><label>Ставка за час, ₽<input type="number" min="0" step="0.01" value={newStaffRate} onChange={(e) => setNewStaffRate(e.target.value)} placeholder="0" /></label><button className="primary-button" disabled={busy}><Plus size={17} />Добавить</button></form>}
            <div className="search-box"><Search size={17} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Найти сотрудника" /></div>
            <div className="staff-table">{filteredStaff.map((person) => <button className="staff-table-row" key={person.id} onClick={() => setModalStaff(person)}><div className="avatar">{person.name.slice(0,1).toUpperCase()}</div><div className="staff-name"><strong>{person.name}</strong><span>{money(person.hourly_rate)} ₽ / час</span></div><div className="staff-data"><strong>{money(shiftFor(person.id).reduce((n,s) => n + Number(s.hours),0))} ч</strong><span>за месяц</span></div><div className="staff-data"><strong>{money(accruedFor(person.id) - paidFor(person.id))} ₽</strong><span>остаток</span></div><MoreHorizontal size={19} /></button>)}</div>
            {filteredStaff.length === 0 && <div className="empty-state">Сотрудники пока не добавлены.</div>}
            {staff.some((p) => !p.is_active) && <div className="archived-list"><div className="archived-heading">Архив сотрудников <span>{staff.filter((p) => !p.is_active).length}</span></div>{staff.filter((p) => !p.is_active).map((person) => <button className="staff-table-row archived-row" key={person.id} onClick={() => setModalStaff(person)}><div className="avatar">{person.name.slice(0,1).toUpperCase()}</div><div className="staff-name"><strong>{person.name}</strong><span>Неактивен · история сохранена</span></div><MoreHorizontal size={19} /></button>)}</div>}
          </section>
        )}

        {view === 'payouts' && (
          <div className="content-grid">
            <section className="panel"><div className="panel-heading"><div><h2>Зафиксировать выплату</h2><p>Можно вносить несколько выплат одному человеку.</p></div><Wallet /></div>
              {workspaceRole !== 'employee' && <form className="stack-form" onSubmit={addPayout}><label>Сотрудник<select value={payoutStaff} onChange={(e) => setPayoutStaff(e.target.value)} required><option value="">Выбери сотрудника</option>{staff.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label><label>Сумма, ₽<input type="number" min="0.01" step="0.01" value={payoutAmount} onChange={(e) => setPayoutAmount(e.target.value)} placeholder="Например, 5000" required /></label><label>Комментарий<input value={payoutNote} onChange={(e) => setPayoutNote(e.target.value)} placeholder="Аванс, зарплата…" /></label><button className="primary-button" disabled={busy}><Check size={17} />Отметить как выплаченное</button></form>}
            </section>
            <section className="panel"><div className="panel-heading"><div><h2>Баланс команды</h2><p>По сменам текущего месяца</p></div><CircleDollarSign /></div>{activeStaff.map((person) => <div className="balance-row" key={person.id}><div className="avatar">{person.name.slice(0,1).toUpperCase()}</div><div className="balance-person"><strong>{person.name}</strong><span>Начислено {money(accruedFor(person.id))} ₽ · выплачено {money(paidFor(person.id))} ₽</span></div><strong>{money(Math.max(0, accruedFor(person.id) - paidFor(person.id)))} ₽</strong></div>)}</section>
            <section className="panel full-span"><div className="panel-heading"><div><h2>История выплат</h2><p>Последние операции</p></div></div>{payouts.slice(0,20).map((item) => <div className="payment-row" key={item.id}><div className="payment-icon"><Wallet size={17} /></div><div><strong>{staff.find((p) => p.id === item.staff_id)?.name || 'Сотрудник'}</strong><span>{new Date(item.paid_at).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })}{item.note ? ' · ' + item.note : ''}</span></div><strong>−{money(item.amount)} ₽</strong></div>)}{payouts.length === 0 && <div className="empty-state">Выплат пока нет.</div>}</section>
          </div>
        )}

        {view === 'stats' && (
          <div className="content-grid"><section className="panel"><div className="panel-heading"><div><h2>Сводка месяца</h2><p>По данным смен и выплат</p></div><ChartNoAxesCombined /></div><div className="stats-list"><StatLine label="Всего отработано" value={money(totalHours) + ' ч'} /><StatLine label="Начислено по ставкам" value={money(totalAccrued) + ' ₽'} /><StatLine label="Выплачено" value={money(totalPaid) + ' ₽'} /><StatLine label="Остаток к выплате" value={money(Math.max(0,totalAccrued-totalPaid)) + ' ₽'} /><StatLine label="Средняя длительность смены" value={money(totalHours / Math.max(1, monthShifts.length)) + ' ч'} /></div></section><section className="panel"><div className="panel-heading"><div><h2>Нагрузка команды</h2><p>Часы по сотрудникам</p></div><Users /></div>{activeStaff.map((person) => { const hours = shiftFor(person.id).reduce((n,s) => n + Number(s.hours),0); const width = totalHours ? Math.min(100, hours / totalHours * 100) : 0; return <div className="bar-row" key={person.id}><div><span>{person.name}</span><strong>{money(hours)} ч</strong></div><div className="bar-track"><span style={{ width: width + '%' }} /></div></div>; })}</section></div>
        )}
      </main>

      <footer className="footer-note"><span>Табель · учёт часов без лишней бухгалтерии</span><button onClick={loadWorkspace}><Settings2 size={14} /> Обновить данные</button></footer>
      {modalStaff && <StaffModal person={modalStaff} shifts={shifts} payouts={payouts} rate={modalStaff.hourly_rate} onClose={() => setModalStaff(null)} onDeactivate={workspaceRole === 'employee' || !modalStaff.is_active || (workspaceRole === 'manager' && modalStaff.role === 'manager') ? null : () => deactivateStaff(modalStaff)} onUpdateRate={workspaceRole === 'employee' ? null : (value) => updateStaffRate(modalStaff, value)} onMakeManager={workspaceRole === 'owner' && modalStaff.user_id && modalStaff.role !== 'owner' ? () => changeMemberRole(modalStaff, modalStaff.role === 'manager' ? 'employee' : 'manager') : null} onTransferCreator={workspaceRole === 'owner' && modalStaff.role === 'manager' ? () => transferCreator(modalStaff) : null} busy={busy} />}
    </div>
  );
}

function Metric({ icon, label, value, suffix }) {
  return <div className="metric-card"><div className="metric-icon">{icon}</div><span>{label}</span><strong>{value}<small> {suffix}</small></strong></div>;
}
function Tab({ active, onClick, icon, label }) {
  return <button className={'tab ' + (active ? 'active' : '')} onClick={onClick}>{icon}<span>{label}</span></button>;
}
function StatLine({ label, value }) {
  return <div className="stat-line"><span>{label}</span><strong>{value}</strong></div>;
}
function StaffModal({ person, shifts, payouts, rate, onClose, onDeactivate, onUpdateRate, onMakeManager, onTransferCreator, busy }) {
  const [rateValue, setRateValue] = useState(String(rate ?? 0));
  const history = shifts.filter((item) => item.staff_id === person.id).sort((a,b) => b.shift_date.localeCompare(a.shift_date));
  const payments = payouts.filter((item) => item.staff_id === person.id);
  const hours = history.reduce((sum,item) => sum + Number(item.hours),0);
  const accrued = history.reduce((sum, item) => sum + Number(item.hours) * Number(item.hourly_rate_snapshot || 0), 0);
  const paid = payments.reduce((sum,item) => sum + Number(item.amount),0);
  async function saveRate(event) { event.preventDefault(); if (onUpdateRate) await onUpdateRate(Number(rateValue)); }
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><div className="staff-modal"><div className="modal-header"><div className="avatar large">{person.name.slice(0,1).toUpperCase()}</div><div><span className="eyebrow">КАРТОЧКА СОТРУДНИКА</span><h2>{person.name}</h2><span className="muted">{money(rate)} ₽ / час · {person.role === 'owner' ? 'Создатель' : person.role === 'manager' ? 'Администратор' : 'Сотрудник'}</span></div><button className="icon-button close-modal" onClick={onClose}><X /></button></div><div className="modal-metrics"><div><span>Часы</span><strong>{money(hours)} ч</strong></div><div><span>Начислено</span><strong>{money(accrued)} ₽</strong></div><div><span>Остаток</span><strong>{money(Math.max(0,accrued-paid))} ₽</strong></div></div>{onMakeManager && <div className="rate-editor"><div><strong>Права доступа</strong><small>{person.role === 'manager' ? 'Сейчас администратор команды' : 'Сейчас обычный сотрудник'}</small></div><button className="secondary-button" type="button" disabled={busy} onClick={onMakeManager}>{person.role === 'manager' ? 'Снять права администратора' : 'Назначить администратором'}</button>{onTransferCreator && <button className="secondary-button" type="button" disabled={busy} onClick={onTransferCreator}>Передать права создателя</button>}</div>}{onUpdateRate && <form className="rate-editor" onSubmit={saveRate}><label>Новая ставка, ₽/час<input type="number" min="0" step="0.01" value={rateValue} onChange={(e) => setRateValue(e.target.value)} /></label><button className="secondary-button" type="submit">Сохранить ставку</button><small>Новая ставка применяется только к будущим сменам.</small></form>}<h3>История смен</h3><div className="modal-history">{history.length ? history.map((item) => <div className="history-row" key={item.id}><span>{new Date(item.shift_date + 'T12:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'short',year:'numeric'})}</span><strong>{money(item.hours)} ч</strong><small>{item.note || '—'}{item.hourly_rate_snapshot != null ? ' · ' + money(item.hourly_rate_snapshot) + ' ₽/ч' : ''}</small></div>) : <p className="muted">Смен пока нет.</p>}</div><h3>Выплаты</h3><div className="modal-history">{payments.length ? payments.map((item) => <div className="history-row" key={item.id}><span>{new Date(item.paid_at).toLocaleDateString('ru-RU')}</span><strong>{money(item.amount)} ₽</strong><small>{item.note || 'Выплата'}</small></div>) : <p className="muted">Выплат пока нет.</p>}</div>{onDeactivate && <button className="danger-button" onClick={onDeactivate}><Trash2 size={16} />Деактивировать сотрудника</button>}</div></div>;
}
function AnonymousStartScreen({ retryAnonymous, busy, message }) {
  return <div className="auth-page"><div className="auth-card">
    <div className="brand-mark"><Coffee /></div>
    <span className="eyebrow">УЧЁТ ДЛЯ КОФЕЙНОЙ КОМАНДЫ</span>
    <h1>Табель</h1>
    <p>Создай свою команду или войди по коду от управляющего. Никакой регистрации, почты, пароля или платного SMS.</p>
    {message && <p className="notice">{message}</p>}
    <button className="primary-button" onClick={retryAnonymous} disabled={busy}>{busy ? 'Подключаем…' : 'Продолжить без регистрации'}</button>
    <small className="muted">Для сохранения доступа приложение создаёт бесплатную анонимную сессию на этом устройстве.</small>
  </div></div>;
}
function SetupScreen() {
  return <div className="auth-page"><div className="auth-card"><div className="brand-mark"><Coffee /></div><h1>Нужно подключить базу</h1><p>Добавь VITE_SUPABASE_URL и VITE_SUPABASE_PUBLISHABLE_KEY в переменные окружения проекта. Секретный service_role key здесь не нужен.</p></div></div>;
}

export default App;