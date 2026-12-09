import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../src-mobile/AppContext';
import { supabase } from '../src-mobile/supabase';
import {
  OSM_ATTRIBUTION,
  OSM_COPYRIGHT_URL,
  PLACE_CATEGORIES,
  buildOsmMapUrl,
  fetchNearbyPlaces,
  formatDistance,
  geocodeLocation,
  isValidCoord,
} from '../src/lib/places';
import {
  getLocationVisibility,
  getSavedPlaces,
  isNeighbourhoodMatch,
  toggleSavedPlaceList,
} from '../src/lib/community';

const BRAND = '#ED69F5';
const BRAND_TINT = '#302432';
const NATIVE_USER_AGENT = Platform.OS === 'web' ? undefined : 'NearNest/1.0 (Expo Mobile)';

const TABS = [
  { key: 'Discover', label: 'Discover', icon: 'sparkles-outline', active: 'sparkles' },
  { key: 'Hosts', label: 'Hosts', icon: 'people-circle-outline', active: 'people-circle' },
  { key: 'Events', label: 'Events', icon: 'calendar-outline', active: 'calendar' },
  { key: 'Friends', label: 'Friends', icon: 'people-outline', active: 'people' },
  { key: 'Messages', label: 'Messages', icon: 'chatbubble-ellipses-outline', active: 'chatbubbles' },
  { key: 'Profile', label: 'Profile', icon: 'person-circle-outline', active: 'person-circle' },
] as const;

type TabKey = (typeof TABS)[number]['key'] | 'Notifications' | 'Chat' | 'Places';
const ACTIVITY_CATEGORIES = ['Coffee & food', 'Outdoors', 'Arts & culture', 'Books & study', 'Fitness', 'Games', 'Volunteering', 'Other'];

type PlaceItem = {
  id: string;
  name: string;
  rawType: string;
  categoryGroup: string;
  lat: number | null;
  lon: number | null;
  distanceKm: number | null;
  icon?: string;
  color?: string;
};

function ActionButton({
  title,
  onPress,
  secondary = false,
  icon,
  disabled = false,
  accessibilityLabel,
}: {
  title: string;
  onPress: () => void;
  secondary?: boolean;
  icon?: any;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || title}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        secondary && s.buttonSecondary,
        disabled && s.buttonDisabled,
        pressed && !disabled && s.pressed,
      ]}
    >
      {icon ? (
        <Ionicons
          name={icon}
          size={17}
          color={secondary ? BRAND : '#19191A'}
          style={{ marginRight: 7 }}
        />
      ) : null}
      <Text style={[s.buttonText, secondary && { color: BRAND }]}>{title}</Text>
    </Pressable>
  );
}

function Field(props: any) {
  return <TextInput placeholderTextColor="#726D88" style={s.input} {...props} />;
}

function EmptyState({
  icon,
  title,
  body,
  action,
  onAction,
}: {
  icon: any;
  title: string;
  body: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <View style={s.empty}>
      <Ionicons name={icon} size={36} color={BRAND} />
      <Text style={s.emptyTitle}>{title}</Text>
      <Text style={s.emptyBody}>{body}</Text>
      {action && onAction ? <ActionButton title={action} onPress={onAction} /> : null}
    </View>
  );
}

export default function Index() {
  const insets = useSafeAreaInsets();
  const { session, profile, setProfile, loading, supabaseConfigured } = useApp();

  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [city, setCity] = useState('');
  const [neighbourhood, setNeighbourhood] = useState('');
  const [interestsText, setInterestsText] = useState('');
  const [locationVisibility, setLocationVisibility] = useState<'none' | 'neighbourhood' | 'precise'>('none');

  const [tab, setTab] = useState<TabKey>('Discover');
  const [people, setPeople] = useState<any[]>([]);
  const [friends, setFriends] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [sentIds, setSentIds] = useState<string[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [messages, setMessages] = useState<any[]>([]);
  const [query, setQuery] = useState('');

  const [target, setTarget] = useState<any>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  // Places discovery state
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeCategory, setPlaceCategory] = useState('all');
  const [places, setPlaces] = useState<PlaceItem[]>([]);
  const [placeBusy, setPlaceBusy] = useState(false);
  const [placeError, setPlaceError] = useState('');
  const [placePermissionBlocked, setPlacePermissionBlocked] = useState(false);
  const [placeStatus, setPlaceStatus] = useState(
    'Search a city or neighbourhood, or tap Use current location.'
  );
  const [lastPlaceArgs, setLastPlaceArgs] = useState<{
    queryText?: string;
    coords?: { lat: number; lon: number; label: string };
  } | null>(null);
  const [activities, setActivities] = useState<any[]>([]);
  const [activityRsvps, setActivityRsvps] = useState<Set<string>>(new Set());
  const [activityBusy, setActivityBusy] = useState(false);
  const [activityError, setActivityError] = useState('');
  const [activityCategory, setActivityCategory] = useState('All');
  const [activitySearch, setActivitySearch] = useState('');
  const [activityComposer, setActivityComposer] = useState(false);
  const [activityTitle, setActivityTitle] = useState('');
  const [activityDescription, setActivityDescription] = useState('');
  const [activityVenue, setActivityVenue] = useState('');
  const [activityCity, setActivityCity] = useState('');
  const [activityDate, setActivityDate] = useState('');
  const [activityType, setActivityType] = useState(ACTIVITY_CATEGORIES[0]);
  const [activityReload, setActivityReload] = useState(0);
  const [partnerEvents, setPartnerEvents] = useState<any[]>([]);
  const [partnerCity, setPartnerCity] = useState('');
  const [partnerState, setPartnerState] = useState('');
  const [partnerCountry, setPartnerCountry] = useState('India');
  const [partnerWhen, setPartnerWhen] = useState('this_weekend');
  const [partnerCategory, setPartnerCategory] = useState('');
  const [partnerFreeOnly, setPartnerFreeOnly] = useState(false);
  const [partnerBusy, setPartnerBusy] = useState(false);
  const [partnerError, setPartnerError] = useState('');
  const [partnerSearched, setPartnerSearched] = useState(false);

  const placeAbortRef = useRef<AbortController | null>(null);
  const placeReqSeqRef = useRef(0);

  useEffect(() => {
    if (profile) {
      setName(profile.name || '');
      setUsername(profile.username || '');
      setBio(profile.bio || '');
      setCity(profile.city || '');
      setNeighbourhood(profile.neighbourhood || '');
      setInterestsText(Array.isArray(profile.interests) ? profile.interests.join(', ') : '');
      setLocationVisibility(getLocationVisibility(profile));
    }
  }, [profile]);

  useEffect(() => {
    if (!['Events', 'Discover'].includes(tab) || !session || !supabase) return;
    let active = true;
    setActivityBusy(true);
    setActivityError('');
    Promise.all([
      supabase.from('community_events').select('id,creator_id,title,description,category,starts_at,venue_name,city,neighbourhood,status').eq('status', 'published').gte('starts_at', new Date(Date.now() - 60 * 60 * 1000).toISOString()).order('starts_at', { ascending: true }).limit(100),
      supabase.from('community_event_attendees').select('event_id').eq('user_id', session.user.id),
    ]).then(([eventRes, rsvpRes]) => {
      if (!active) return;
      const failure = eventRes.error || rsvpRes.error;
      if (failure) {
        setActivityError(failure.message);
        setActivities([]);
        setActivityRsvps(new Set());
      } else {
        setActivities(eventRes.data || []);
        setActivityRsvps(new Set((rsvpRes.data || []).map((row: any) => row.event_id)));
      }
    }).catch((e: any) => { if (active) setActivityError(e?.message || 'Could not load activities.'); })
      .finally(() => { if (active) setActivityBusy(false); });
    return () => { active = false; };
  }, [tab, session?.user?.id, activityReload]);

  useEffect(() => {
    return () => {
      if (placeAbortRef.current) placeAbortRef.current.abort();
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!supabase || !session) return;
    setRefreshing(true);
    setError('');
    try {
      const id = session.user.id;
      const [pRes, rRes, fRes, sRes, nRes, lRes] = await Promise.all([
        supabase
          .from('profiles')
          .select('id,name,username,bio,city,neighbourhood,avatar_url,interests,settings,location_sharing')
          .neq('id', id)
          .order('updated_at', { ascending: false })
          .limit(100),
        supabase
          .from('friend_requests')
          .select('id,sender_id,receiver_id,status,created_at')
          .eq('receiver_id', id)
          .eq('status', 'pending')
          .order('created_at', { ascending: false }),
        supabase
          .from('friendships')
          .select('friend_id,created_at')
          .eq('user_id', id)
          .order('created_at', { ascending: false }),
        supabase
          .from('friend_requests')
          .select('receiver_id')
          .eq('sender_id', id)
          .eq('status', 'pending'),
        supabase
          .from('notifications')
          .select('*')
          .eq('user_id', id)
          .order('created_at', { ascending: false })
          .limit(50),
        supabase.from('user_locations').select('user_id,latitude,longitude,updated_at'),
      ]);

      const firstError = pRes.error || rRes.error || fRes.error || sRes.error || nRes.error;
      if (firstError) setError(firstError.message);

      const sharedLocSet = new Set(
        (lRes.data || [])
          .filter((l: any) => isValidCoord(Number(l.latitude), Number(l.longitude)))
          .map((l: any) => l.user_id)
      );

      const allPeople = pRes.data || [];
      const byId = new Map(allPeople.map((p: any) => [p.id, p]));
      const reqRows = rRes.data || [];
      const friendRows = fRes.data || [];

      const missingIds = [
        ...reqRows.map((r: any) => r.sender_id),
        ...friendRows.map((f: any) => f.friend_id),
      ].filter((uid) => uid && !byId.has(uid));

      if (missingIds.length) {
        const { data: extra } = await supabase
          .from('profiles')
          .select('id,name,username,bio,city,neighbourhood,avatar_url,interests,settings,location_sharing')
          .in('id', [...new Set(missingIds)]);
        for (const p of extra || []) byId.set(p.id, p);
      }

      setPeople(allPeople);
      setRequests(
        reqRows.map((r: any) => ({
          ...r,
          sender: byId.get(r.sender_id) || { id: r.sender_id, name: 'NearNest member' },
        }))
      );
      setSentIds((sRes.data || []).map((x: any) => x.receiver_id));
      setFriends(
        friendRows
          .map((f: any) => {
            const person = byId.get(f.friend_id);
            return person ? { ...person, hasSharedLocation: sharedLocSet.has(person.id) } : null;
          })
          .filter(Boolean)
      );
      setNotifications(nRes.data || []);
    } catch (e: any) {
      setError(e?.message || 'Could not load community data.');
    } finally {
      setRefreshing(false);
    }
  }, [session]);

  useEffect(() => {
    if (session) refresh();
  }, [session, refresh]);

  // Realtime notifications subscription
  useEffect(() => {
    if (!supabase || !session?.user?.id) return;
    const uid = session.user.id;
    const notifCh = supabase
      .channel(`expo-notifs-${uid}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${uid}` },
        (payload: any) => {
          if (payload.new) {
            setNotifications((prev) =>
              prev.some((n) => n.id === payload.new.id) ? prev : [payload.new, ...prev]
            );
            if (payload.new.type === 'friend_request' || payload.new.type === 'friend_accepted') {
              refresh();
            }
          }
        }
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(notifCh);
    };
  }, [session?.user?.id, refresh]);

  // Realtime chat subscription while viewing Chat
  useEffect(() => {
    if (!supabase || !session?.user?.id || !target?.id || tab !== 'Chat') return;
    const uid = session.user.id;
    const otherId = target.id;
    const ch = supabase
      .channel(`expo-chat-${[uid, otherId].sort().join('-')}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        (payload: any) => {
          const m = payload.new;
          const matches =
            (m.sender_id === uid && m.receiver_id === otherId) ||
            (m.sender_id === otherId && m.receiver_id === uid);
          if (!matches) return;
          setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
          if (m.sender_id === otherId && !m.read_at) {
            supabase
              ?.from('messages')
              .update({ read_at: new Date().toISOString() })
              .eq('id', m.id)
              .then(() => {});
          }
        }
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(ch);
    };
  }, [session?.user?.id, target?.id, tab]);

  const savedPlaces = useMemo(() => getSavedPlaces(profile), [profile]);
  const savedIds = useMemo(() => new Set(savedPlaces.map((p) => p.id)), [savedPlaces]);
  const friendIds = useMemo(() => new Set(friends.map((f) => f.id)), [friends]);
  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !n.read_at).length,
    [notifications]
  );

  const filteredPeople = useMemo(() => {
    const q = query.trim().toLowerCase();
    return people.filter((p) => {
      if (friendIds.has(p.id)) return false;
      if (!q) return true;
      const ints = Array.isArray(p.interests) ? p.interests.join(' ') : '';
      return `${p.name || ''} ${p.username || ''} ${p.city || ''} ${p.neighbourhood || ''} ${ints}`
        .toLowerCase()
        .includes(q);
    });
  }, [people, friendIds, query]);

  const neighbourhoodPeers = useMemo(
    () => people.filter((p) => isNeighbourhoodMatch(p, profile?.city)),
    [people, profile?.city]
  );

  const filteredPlaces = useMemo(() => {
    if (placeCategory === 'all') return places;
    return places.filter((p) => p.categoryGroup === placeCategory);
  }, [places, placeCategory]);

  async function auth(isSignup: boolean) {
    if (!supabase || !supabaseConfigured) {
      Alert.alert(
        'Setup needed',
        'Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env and restart Expo.'
      );
      return;
    }
    if (!email.trim() || !password) {
      Alert.alert('Missing details', 'Enter your email and password.');
      return;
    }
    if (password.length < 6) {
      Alert.alert('Password too short', 'Password must be at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      const res = isSignup
        ? await supabase.auth.signUp({
            email: email.trim(),
            password,
            options: {
              data: { name: name.trim() },
              ...(process.env.EXPO_PUBLIC_AUTH_REDIRECT_URL
                ? { emailRedirectTo: process.env.EXPO_PUBLIC_AUTH_REDIRECT_URL }
                : {}),
            },
          })
        : await supabase.auth.signInWithPassword({ email: email.trim(), password });

      if (res.error) {
        Alert.alert('Authentication', res.error.message);
      } else if (isSignup && !res.data.session) {
        Alert.alert('Confirm email', 'Check your inbox and open the confirmation link. A localhost link only works on the computer running the website; use a public website address to confirm on your phone.');
        setAuthMode('login');
      }
    } catch (error: any) {
      const message = error?.name === 'TypeError' || /failed to fetch|networkerror|load failed/i.test(error?.message || '')
        ? 'NearNest could not reach Supabase. Check your internet connection and that the Supabase project is active. Confirm EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY belong to the same project, then restart Expo after changing .env.'
        : error?.message || 'Authentication failed. Please try again.';
      Alert.alert('Connection problem', message);
    } finally {
      setBusy(false);
    }
  }

  async function getDeviceCoordsWithConsent(): Promise<{ lat: number; lon: number }> {
    if (Platform.OS !== 'web') {
      const servicesOn = await Location.hasServicesEnabledAsync();
      if (!servicesOn) {
        throw new Error(
          'Device location services are turned off. Enable Location in device settings or search by city.'
        );
      }
    }

    let perm = await Location.getForegroundPermissionsAsync();
    if (perm.status !== 'granted') {
      perm = await Location.requestForegroundPermissionsAsync();
    }
    if (perm.status !== 'granted') {
      setPlacePermissionBlocked(perm.canAskAgain === false);
      throw new Error(
        perm.canAskAgain === false
          ? 'Location permission is turned off in system settings. Open Settings to allow it, or search by city.'
          : 'Location permission denied. Search for a city or neighbourhood above.'
      );
    }
    setPlacePermissionBlocked(false);

    if (Platform.OS !== 'web') {
      const cached = await Location.getLastKnownPositionAsync({
        maxAge: 10 * 60 * 1000,
        requiredAccuracy: 1500,
      });
      if (cached && isValidCoord(cached.coords.latitude, cached.coords.longitude)) {
        return { lat: cached.coords.latitude, lon: cached.coords.longitude };
      }
    }

    const current: any = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise((_, reject) =>
        setTimeout(
          () => reject(new Error('GPS took too long to respond. Try searching by city instead.')),
          15000
        )
      ),
    ]);

    if (!current || !isValidCoord(current.coords?.latitude, current.coords?.longitude)) {
      throw new Error('Could not read valid device coordinates.');
    }
    return { lat: current.coords.latitude, lon: current.coords.longitude };
  }

  async function saveProfile() {
    if (!session || !supabase) return;
    const uname = username.trim().replace(/^@/, '').toLowerCase();
    if (!name.trim()) {
      Alert.alert('Name required', 'Enter your display name before saving.');
      return;
    }
    if (uname && uname.length < 3) {
      Alert.alert('Username too short', 'Username must be at least 3 characters.');
      return;
    }

    setBusy(true);
    const nextSettings = {
      ...(profile?.settings || {}),
      location_visibility: 'none',
    };

    const profileUpdates = {
        name: name.trim(),
        username: uname || null,
        bio: bio.trim(),
        city: city.trim() || null,
        neighbourhood: null,
        interests: interestsText
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean)
          .slice(0, 12),
        location_sharing: false,
        completed_onboarding: true,
        settings: nextSettings,
        updated_at: new Date().toISOString(),
    };
    let { data, error: saveErr } = await supabase.from('profiles').update(profileUpdates)
      .eq('id', session.user.id).select().maybeSingle();
    if (!saveErr && !data) {
      const inserted = await supabase.from('profiles').insert({ id: session.user.id, ...profileUpdates }).select().single();
      data = inserted.data;
      saveErr = inserted.error;
    }

    if (saveErr) {
      setBusy(false);
      Alert.alert('Could not save profile', saveErr.message);
      return;
    }

    setBusy(false);
    setProfile(data);
    Alert.alert('Saved', 'Your profile and city preferences were updated.');
    refresh();
  }

  async function toggleSavedPlace(place: PlaceItem) {
    if (!supabase || !session || !profile) return;
    const prevSettings = profile.settings || {};
    const nextSaved = toggleSavedPlaceList(savedPlaces, place);
    const nextSettings = { ...prevSettings, saved_places: nextSaved };

    setProfile({ ...profile, settings: nextSettings });
    const { data, error: saveErr } = await supabase
      .from('profiles')
      .update({ settings: nextSettings, updated_at: new Date().toISOString() })
      .eq('id', session.user.id)
      .select()
      .single();

    if (saveErr) {
      setProfile({ ...profile, settings: prevSettings });
      Alert.alert('Could not save place', saveErr.message);
    } else {
      setProfile(data);
    }
  }

  async function pickAndUploadPhoto() {
    if (!supabase || !session) return;
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (perm.status !== 'granted') {
      Alert.alert('Photo permission', 'Allow photo library access to update your profile picture.');
      return;
    }
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.75,
    });
    if (picked.canceled || !picked.assets?.length) return;
    const asset = picked.assets[0];
    setPhotoBusy(true);
    try {
      const resp = await fetch(asset.uri);
      const buffer = await resp.arrayBuffer();
      if (buffer.byteLength > 5 * 1024 * 1024) {
        throw new Error('Please choose an image smaller than 5 MB.');
      }
      const rawExt = (asset.fileName?.split('.').pop() || 'jpg')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
      const path = `${session.user.id}/avatar-${Date.now()}.${rawExt || 'jpg'}`;
      const { error: uploadErr } = await supabase.storage
        .from('profile-photos')
        .upload(path, buffer, {
          upsert: true,
          contentType: asset.mimeType || 'image/jpeg',
        });
      if (uploadErr) throw uploadErr;

      const { data: urlData } = supabase.storage.from('profile-photos').getPublicUrl(path);
      const { data, error: profErr } = await supabase
        .from('profiles')
        .upsert({
          id: session.user.id,
          avatar_url: urlData.publicUrl,
          updated_at: new Date().toISOString(),
        })
        .select()
        .single();
      if (profErr) throw profErr;
      setProfile(data);
      Alert.alert('Updated', 'Your profile photo was updated.');
    } catch (e: any) {
      Alert.alert('Photo upload failed', e?.message || 'Verify the profile-photos storage bucket.');
    } finally {
      setPhotoBusy(false);
    }
  }

  async function sendRequest(person: any) {
    if (!session || !supabase) return;
    if (sentIds.includes(person.id)) {
      Alert.alert('Already sent', 'You have already sent a pending request to this member.');
      return;
    }
    const { error: e } = await supabase
      .from('friend_requests')
      .insert({ sender_id: session.user.id, receiver_id: person.id, status: 'pending' });
    if (e) {
      Alert.alert('Friend request failed', e.message);
    } else {
      setSentIds((v) => [...v, person.id]);
      Alert.alert(
        'Request sent',
        `Your request was sent to ${person.name || person.username || 'this member'}.`
      );
      refresh();
    }
  }

  async function respondRequest(req: any, accept: boolean) {
    if (!session || !supabase) return;
    try {
      const { error: updateErr } = await supabase
        .from('friend_requests')
        .update({ status: accept ? 'accepted' : 'rejected', updated_at: new Date().toISOString() })
        .eq('id', req.id)
        .eq('receiver_id', session.user.id);
      if (updateErr) throw updateErr;

      if (accept) {
        const { error: linkErr } = await supabase
          .from('friendships')
          .upsert(
            [
              { user_id: session.user.id, friend_id: req.sender_id },
              { user_id: req.sender_id, friend_id: session.user.id },
            ],
            { onConflict: 'user_id,friend_id', ignoreDuplicates: true }
          );
        if (linkErr) throw linkErr;
      }
      await refresh();
    } catch (e: any) {
      Alert.alert('Could not update request', e?.message || 'Please try again.');
    }
  }

  async function openChat(person: any) {
    if (!session || !supabase) return;
    setTarget(person);
    setTab('Chat');
    const uid = session.user.id;
    const { data, error: e } = await supabase
      .from('messages')
      .select('id,sender_id,receiver_id,content,read_at,created_at')
      .or(
        `and(sender_id.eq.${uid},receiver_id.eq.${person.id}),and(sender_id.eq.${person.id},receiver_id.eq.${uid})`
      )
      .order('created_at', { ascending: true })
      .limit(300);

    if (e) {
      Alert.alert('Messages could not load', e.message);
    } else {
      setMessages(data || []);
      await supabase
        .from('messages')
        .update({ read_at: new Date().toISOString() })
        .eq('sender_id', person.id)
        .eq('receiver_id', uid)
        .is('read_at', null);
    }
  }

  async function sendMessage() {
    if (!session || !target || !supabase || !draft.trim()) return;
    const content = draft.trim();
    if (content.length > 4000) {
      Alert.alert('Message too long', 'Keep messages under 4,000 characters.');
      return;
    }
    setDraft('');
    const { data, error: e } = await supabase
      .from('messages')
      .insert({ sender_id: session.user.id, receiver_id: target.id, content })
      .select()
      .single();
    if (e) {
      setDraft(content);
      Alert.alert('Message failed', e.message);
    } else if (data) {
      setMessages((v) => (v.some((m) => m.id === data.id) ? v : [...v, data]));
    }
  }

  async function openNotification(n: any) {
    if (!n.read_at && supabase && session?.user?.id) {
      setNotifications((prev) =>
        prev.map((item) =>
          item.id === n.id ? { ...item, read_at: new Date().toISOString() } : item
        )
      );
      await supabase
        .from('notifications')
        .update({ read_at: new Date().toISOString() })
        .eq('id', n.id)
        .eq('user_id', session.user.id);
    }
    if (n.type === 'friend_request' || n.type === 'friend_accepted') {
      setTab('Friends');
    } else if (n.type === 'message') {
      setTab('Messages');
    }
  }

  async function runPlaceSearch(args: {
    queryText?: string;
    coords?: { lat: number; lon: number; label: string };
  }) {
    if (placeAbortRef.current) placeAbortRef.current.abort();
    const controller = new AbortController();
    placeAbortRef.current = controller;
    const reqId = ++placeReqSeqRef.current;

    setLastPlaceArgs(args);
    setPlaceBusy(true);
    setPlaceError('');
    setPlacePermissionBlocked(false);

    try {
      let lat = args.coords?.lat;
      let lon = args.coords?.lon;
      let label = args.coords?.label || 'your current location';

      if (args.queryText) {
        setPlaceStatus(`Finding "${args.queryText}"…`);
        const geo = await geocodeLocation(args.queryText, {
          signal: controller.signal,
          userAgent: NATIVE_USER_AGENT,
        });
        if (reqId !== placeReqSeqRef.current) return;
        lat = geo.lat;
        lon = geo.lon;
        label = geo.label;
      }

      if (!isValidCoord(lat, lon)) {
        throw new Error('Could not resolve valid coordinates for that location.');
      }

      setPlaceStatus(`Searching OpenStreetMap near ${label}…`);
      const list = await fetchNearbyPlaces(lat as number, lon as number, {
        signal: controller.signal,
        radiusMeters: 4000,
        userAgent: NATIVE_USER_AGENT,
      });
      if (reqId !== placeReqSeqRef.current) return;

      setPlaces(list);
      setPlaceStatus(
        list.length
          ? `Showing ${list.length} mapped places within 4 km of ${label}.`
          : `No mapped places found near ${label}. Try another area.`
      );
      if (!list.length) {
        setPlaceError(`No mapped places found near ${label}. Try another neighbourhood.`);
      }
    } catch (e: any) {
      if (e?.name === 'AbortError' || reqId !== placeReqSeqRef.current) return;
      const msg = e?.message || 'Could not load nearby places.';
      setPlaceError(msg);
      setPlaceStatus(msg);
    } finally {
      if (reqId === placeReqSeqRef.current) setPlaceBusy(false);
    }
  }

  async function searchByText() {
    if (!placeQuery.trim()) {
      setPlaceError('Enter a city, neighbourhood, or landmark first, or tap Use current location.');
      return;
    }
    await runPlaceSearch({ queryText: placeQuery.trim() });
  }

  async function searchByDeviceLocation() {
    if (placeAbortRef.current) placeAbortRef.current.abort();
    const reqId = ++placeReqSeqRef.current;
    setPlaceBusy(true);
    setPlaceError('');
    setPlaceStatus('Checking device location permission…');
    try {
      const coords = await getDeviceCoordsWithConsent();
      if (reqId !== placeReqSeqRef.current) return;
      await runPlaceSearch({
        coords: { lat: coords.lat, lon: coords.lon, label: 'your current location' },
      });
    } catch (e: any) {
      if (reqId !== placeReqSeqRef.current) return;
      setPlaceBusy(false);
      const msg = e?.message || 'Could not read your device location.';
      setPlaceError(msg);
      setPlaceStatus(msg);
    }
  }

  async function meetUp(place: PlaceItem) {
    if (place.lat == null || place.lon == null) return;
    const url = buildOsmMapUrl(place.lat, place.lon);
    if (!url) return;
    try {
      await Share.share({
        title: `Meet at ${place.name}`,
        message: `Want to meet at ${place.name}? ${url}`,
      });
    } catch {
      Alert.alert('Meet up link', url);
    }
  }

  if (loading) {
    return (
      <View style={s.center}>
        <ActivityIndicator size="large" color={BRAND} />
      </View>
    );
  }

  if (!session) {
    return (
      <KeyboardAvoidingView
        style={s.center}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={[
            s.auth,
            { paddingTop: Math.max(24, insets.top), paddingBottom: Math.max(24, insets.bottom) },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={s.brandMark}>
            <Ionicons name="people" size={28} color="#19191A" />
          </View>
          <Text style={s.logo}>NearNest</Text>
          <Text style={s.subtitleAuth}>Your neighbourhood, closer.</Text>

          {!supabaseConfigured ? (
            <View style={s.errorBox}>
              <Text style={s.errorText}>
                Supabase environment variables are not configured. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env and restart Expo.
              </Text>
            </View>
          ) : null}

          {authMode === 'signup' ? (
            <Field
              value={name}
              onChangeText={setName}
              placeholder="Full name"
              accessibilityLabel="Full name"
            />
          ) : null}
          <Field
            value={email}
            onChangeText={setEmail}
            placeholder="Email"
            autoCapitalize="none"
            keyboardType="email-address"
            accessibilityLabel="Email"
          />
          <Field
            value={password}
            onChangeText={setPassword}
            placeholder="Password (min 6 characters)"
            secureTextEntry
            accessibilityLabel="Password"
          />

          <ActionButton
            title={busy ? 'Please wait…' : authMode === 'signup' ? 'Create account' : 'Sign in'}
            onPress={() => auth(authMode === 'signup')}
            icon={authMode === 'signup' ? 'person-add-outline' : 'log-in-outline'}
            disabled={busy}
          />
          <ActionButton
            title={authMode === 'login' ? 'New here? Create an account' : 'Already have an account? Sign in'}
            secondary
            onPress={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}
          />
          <Text style={s.muted}>
            Your location is private by default and never shared unless you opt in.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  const renderPerson = (p: any, isFriend = false) => (
    <View style={s.card} key={p.id}>
      <View style={s.personRow}>
        <View style={s.avatar}>
          {p.avatar_url ? (
            <Image source={{ uri: p.avatar_url }} style={s.avatarImg} />
          ) : (
            <Text style={s.avatarText}>{(p.name || p.username || 'N').slice(0, 1).toUpperCase()}</Text>
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.cardTitle}>{p.name || p.username || 'NearNest member'}</Text>
          <Text style={s.mutedLine}>
            {p.username ? `@${p.username}` : 'Username not set'}
            {p.city ? ` · ${p.city}` : ''}
            {p.neighbourhood ? ` (${p.neighbourhood})` : ''}
            {isFriend && p.hasSharedLocation ? ' · Sharing location' : ''}
          </Text>
        </View>
      </View>
      {p.bio ? <Text style={s.paragraph}>{p.bio}</Text> : null}
      {isFriend ? (
        <ActionButton title="Message" icon="chatbubble-outline" onPress={() => openChat(p)} />
      ) : (
        <ActionButton
          title={sentIds.includes(p.id) ? 'Request sent' : 'Add friend'}
          icon={sentIds.includes(p.id) ? 'checkmark-circle-outline' : 'person-add-outline'}
          secondary={sentIds.includes(p.id)}
          disabled={sentIds.includes(p.id)}
          onPress={() => sendRequest(p)}
        />
      )}
    </View>
  );

  const renderPlaceCard = (p: PlaceItem) => {
    const isSaved = savedIds.has(p.id);
    const mapUrl = p.lat != null && p.lon != null ? buildOsmMapUrl(p.lat, p.lon) : null;
    return (
      <View key={p.id} style={s.card}>
        <View style={s.personRow}>
          <View style={s.placeIcon}>
            <Ionicons
              name={
                p.categoryGroup === 'outdoors'
                  ? 'leaf-outline'
                  : p.categoryGroup === 'food'
                  ? 'cafe-outline'
                  : p.categoryGroup === 'culture'
                  ? 'book-outline'
                  : 'location-outline'
              }
              size={22}
              color={BRAND}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.cardTitle}>{p.name}</Text>
            <Text style={s.mutedLine}>
              {p.rawType}
              {typeof p.distanceKm === 'number' ? ` · ${formatDistance(p.distanceKm)} away` : ''}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isSaved ? `Remove ${p.name} from saved places` : `Save ${p.name}`}
            onPress={() => toggleSavedPlace(p)}
            style={s.iconTap}
          >
            <Ionicons
              name={isSaved ? 'heart' : 'heart-outline'}
              size={22}
              color={isSaved ? '#C73549' : BRAND}
            />
          </Pressable>
        </View>

        <View style={s.placeBtnRow}>
          {mapUrl ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open ${p.name} on map`}
              style={s.smallPillBtn}
              onPress={() => Linking.openURL(mapUrl)}
            >
              <Ionicons name="open-outline" size={15} color={BRAND} />
              <Text style={s.smallPillText}>Open map</Text>
            </Pressable>
          ) : null}
          {mapUrl ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Share meet-up link for ${p.name}`}
              style={s.smallPillBtn}
              onPress={() => meetUp(p)}
            >
              <Ionicons name="share-outline" size={15} color={BRAND} />
              <Text style={s.smallPillText}>Meet up</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  };

  const visibleActivities = activities.filter((item) =>
    (activityCategory === 'All' || item.category === activityCategory) &&
    `${item.title} ${item.description} ${item.category} ${item.venue_name} ${item.city} ${item.neighbourhood || ''}`.toLowerCase().includes(activitySearch.trim().toLowerCase())
  );

  async function searchPartnerEvents() {
    if (!supabase) return;
    const city = (partnerCity || profile?.city || '').trim();
    if (city.length < 2 || partnerCountry.trim().length < 2) {
      Alert.alert('Choose a city and country', 'Enter a city and country to search public events.');
      return;
    }
    setPartnerBusy(true); setPartnerError('');
    setPartnerSearched(true);
    const { data, error: fnError } = await supabase.functions.invoke('discover-events', {
      body: { city, state: partnerState.trim(), country: partnerCountry.trim(), when: partnerWhen, category: partnerCategory, freeOnly: partnerFreeOnly, page: 0 },
    });
    setPartnerBusy(false);
    if (fnError || data?.error) {
      setPartnerError(data?.error || fnError?.message || 'Public event search is temporarily unavailable.');
      setPartnerEvents([]);
    } else setPartnerEvents(data?.events || []);
  }

  async function toggleActivityRsvp(item: any) {
    if (!session || !supabase) return;
    const going = activityRsvps.has(item.id);
    const result = going
      ? await supabase.from('community_event_attendees').delete().eq('event_id', item.id).eq('user_id', session.user.id)
      : await supabase.from('community_event_attendees').insert({ event_id: item.id, user_id: session.user.id });
    if (result.error) Alert.alert('Could not update your place', result.error.message);
    else {
      setActivityRsvps((previous) => {
        const next = new Set(previous);
        if (going) next.delete(item.id); else next.add(item.id);
        return next;
      });
    }
  }

  async function publishActivity() {
    if (!session || !supabase) return;
    const startsAt = new Date(activityDate.trim().replace(' ', 'T'));
    if (activityTitle.trim().length < 4) {
      Alert.alert('Add an activity name', 'Use at least 4 characters for the activity name.');
      return;
    }
    if (!Number.isFinite(startsAt.getTime()) || startsAt.getTime() <= Date.now()) {
      Alert.alert('Choose a future time', 'Enter the time as YYYY-MM-DD HH:MM, for example 2026-12-31 18:30.');
      return;
    }
    setActivityBusy(true);
    const { error: publishError } = await supabase.from('community_events').insert({
      creator_id: session.user.id,
      title: activityTitle.trim(),
      description: activityDescription.trim(),
      category: activityType,
      starts_at: startsAt.toISOString(),
      venue_name: activityVenue.trim(),
      city: activityCity.trim() || profile?.city?.trim() || '',
      neighbourhood: profile?.neighbourhood || null,
    });
    setActivityBusy(false);
    if (publishError) Alert.alert('Could not publish activity', publishError.message);
    else {
      setActivityComposer(false);
      setActivityTitle(''); setActivityDescription(''); setActivityVenue(''); setActivityDate('');
      setActivityReload((value) => value + 1);
      Alert.alert('Activity posted', 'Your neighbours can now discover it.');
    }
  }

  async function cancelActivity(item: any) {
    const client = supabase;
    if (!session || !client) return;
    Alert.alert('Cancel this activity?', 'Neighbours will no longer see it as upcoming.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Cancel activity', style: 'destructive', onPress: async () => {
        const { error: cancelError } = await client.from('community_events').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', item.id).eq('creator_id', session.user.id);
        if (cancelError) Alert.alert('Could not cancel activity', cancelError.message);
        else setActivityReload((value) => value + 1);
      } },
    ]);
  }

  return (
    <View style={s.page}>
      <View style={[s.header, { paddingTop: Math.max(16, insets.top + 10) }]}>
        <View style={s.brandMarkSmall}>
          <Ionicons name="people" size={20} color="#19191A" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.logoSmall}>NearNest</Text>
          <Text style={s.headerSubtitle}>{profile?.city || 'Your local community'}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            unreadNotifCount ? `Notifications, ${unreadNotifCount} unread` : 'Notifications'
          }
          onPress={() => setTab('Notifications')}
          style={s.headerIcon}
        >
          <Ionicons name="notifications-outline" size={22} color={BRAND} />
          {unreadNotifCount > 0 ? <View style={s.unreadDot} /> : null}
        </Pressable>
      </View>

      {tab === 'Chat' ? (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 12 : 0}
        >
          <View style={s.chatHeader}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back to messages"
              onPress={() => setTab('Messages')}
              style={s.iconTap}
            >
              <Ionicons name="arrow-back" size={22} color={BRAND} />
            </Pressable>
            <Text style={s.chatTitle}>{target?.name || target?.username || 'Chat'}</Text>
          </View>
          <ScrollView style={s.content} contentContainerStyle={{ paddingBottom: 16 }}>
            {messages.map((m) => {
              const mine = m.sender_id === session.user.id;
              return (
                <View key={m.id} style={[s.bubble, mine && s.mine]}>
                  <Text style={mine ? { color: '#19191A' } : { color: '#F2EFE8' }}>{m.content}</Text>
                  <Text style={[s.tiny, mine && { color: '#DCD8F2' }]}>
                    {new Date(m.created_at).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </Text>
                </View>
              );
            })}
            {!messages.length ? (
              <EmptyState
                icon="chatbubble-ellipses-outline"
                title="Say hello"
                body="Your messages are saved and synced in real time."
              />
            ) : null}
          </ScrollView>
          <View style={[s.sendRow, { paddingBottom: Math.max(10, insets.bottom) }]}>
            <View style={{ flex: 1 }}>
              <Field
                value={draft}
                onChangeText={setDraft}
                placeholder="Write a message…"
                maxLength={4000}
              />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send message"
              style={s.sendIcon}
              onPress={sendMessage}
            >
              <Ionicons name="send" color="#19191A" size={19} />
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      ) : (
        <ScrollView
          style={s.content}
          contentContainerStyle={{ paddingBottom: 24 }}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={BRAND} />}
        >
          {error ? (
            <View style={s.errorBox}>
              <Ionicons name="alert-circle-outline" size={20} color="#FFB6AD" />
              <Text style={s.errorText}>{error}</Text>
              <ActionButton title="Retry" secondary onPress={refresh} />
            </View>
          ) : null}

          {tab === 'Discover' ? (
            <>
              <Text style={s.eyebrow}>YOUR CITY, YOUR PLANS</Text>
              <Text style={s.hero}>Find your next.{'\n'}good thing.</Text>
              <Text style={s.paragraph}>
                Discover upcoming events, meet organizers, and stay connected.
              </Text>

              {profile && !profile.completed_onboarding ? (
                <View style={s.notice}>
                  <Ionicons name="person-circle-outline" size={22} color={BRAND} />
                  <View style={{ flex: 1 }}>
                    <Text style={[s.cardTitle, { marginBottom: 2 }]}>Finish setting up your profile</Text>
                    <Text style={[s.noticeText, { marginBottom: 8 }]}>
                      Add your city, bio, and interests so event hosts can recognize you.
                    </Text>
                    <ActionButton
                      title="Complete profile"
                      icon="create-outline"
                      onPress={() => setTab('Profile')}
                    />
                  </View>
                </View>
              ) : null}

              <View style={s.quickGrid}>
                {[
                  { label: 'Discover hosts', icon: 'people-outline', dest: 'Hosts' as TabKey, color: '#EAE3FF' },
                  { label: 'Browse events', icon: 'calendar-outline', dest: 'Events' as TabKey, color: '#FFEAD5' },
                  { label: 'Friends', icon: 'people-circle-outline', dest: 'Friends' as TabKey, color: '#FFEAD5' },
                  { label: 'Messages', icon: 'chatbubble-ellipses-outline', dest: 'Messages' as TabKey, color: '#DCEBFF' },
                ].map((x) => (
                  <Pressable
                    key={x.label}
                    accessibilityRole="button"
                    style={s.quickCard}
                    onPress={() => setTab(x.dest)}
                  >
                    <View style={[s.quickIcon, { backgroundColor: x.color }]}>
                      <Ionicons name={x.icon as any} size={23} color={BRAND} />
                    </View>
                    <Text style={s.quickLabel}>{x.label}</Text>
                    <Ionicons name="arrow-forward-circle-outline" size={21} color={BRAND} />
                  </Pressable>
                ))}
              </View>

              <View style={s.card}>
                <Text style={s.cardTitle}>Your profile</Text>
                <Text style={s.paragraph}>
                  {profile?.bio || 'Add a bio, interests, and city to help neighbours find you.'}
                </Text>
                <ActionButton
                  title="Edit profile"
                  icon="create-outline"
                  onPress={() => setTab('Profile')}
                  secondary
                />
              </View>

              <View style={s.activityActionsRow}>
                <Text style={s.sectionTitle}>Upcoming events</Text>
                <ActionButton title="All events" secondary onPress={() => setTab('Events')} />
              </View>
              {activities.slice(0, 4).map((item) => (
                <Pressable key={item.id} style={s.activityCard} onPress={() => setTab('Events')}>
                  <View style={s.activityDateTile}><Text style={s.activityDateMonth}>{new Date(item.starts_at).toLocaleDateString(undefined, { month: 'short' })}</Text><Text style={s.activityDateDay}>{new Date(item.starts_at).getDate()}</Text></View>
                  <View style={{ flex: 1 }}><Text style={s.activityCategoryText}>{item.category}</Text><Text style={s.cardTitle}>{item.title}</Text><Text style={s.mutedLine}>{item.venue_name} · {item.city}</Text></View>
                  <Ionicons name="chevron-forward" size={18} color={BRAND} />
                </Pressable>
              ))}
              {!activities.length && <EmptyState icon="calendar-outline" title="No events listed yet" body="Start with a local event or browse public listings in your city." action="Browse events" onAction={() => setTab('Events')} />}
            </>
          ) : null}

          {tab === 'Hosts' ? (
            <>
              <Text style={s.heading}>Discover people</Text>
              <Text style={s.paragraph}>
                  Find organizers and members with shared event interests.
              </Text>
              <Field
                value={query}
                onChangeText={setQuery}
                placeholder="Search name, username, city, or interests"
                autoCapitalize="none"
              />
              <Text style={s.sectionHint}>
                {filteredPeople.length} member{filteredPeople.length === 1 ? '' : 's'} shown
              </Text>
              {filteredPeople.map((p) => renderPerson(p))}
              {!filteredPeople.length && !error ? (
                <EmptyState
                  icon="people-outline"
                  title={people.length ? 'No matches found' : 'No other profiles found yet'}
                  body={
                    people.length
                      ? 'Try another search term.'
                      : 'Create a second account or ask a neighbour to sign up.'
                  }
                  action="Refresh"
                  onAction={refresh}
                />
              ) : null}

            </>
          ) : null}

          {tab === 'Places' ? (
            <>
              <Text style={s.heading}>Nearby places</Text>
              <Text style={s.paragraph}>
                Search any city or neighbourhood below, or tap Use current location. Your search coordinates are not saved to your profile.
              </Text>
              <Field
                value={placeQuery}
                onChangeText={setPlaceQuery}
                placeholder="Search city, neighbourhood, or landmark"
                autoCapitalize="words"
                returnKeyType="search"
                onSubmitEditing={searchByText}
              />
              <ActionButton
                title={placeBusy ? 'Searching…' : 'Search this location'}
                icon="search-outline"
                onPress={searchByText}
                disabled={placeBusy}
              />
              <ActionButton
                title="Use current location"
                icon="navigate-outline"
                secondary
                onPress={searchByDeviceLocation}
                disabled={placeBusy}
              />
              <Text style={s.sectionHint}>{placeStatus}</Text>

              {placeBusy ? <ActivityIndicator color={BRAND} style={{ marginVertical: 14 }} /> : null}

              {placeError ? (
                <View style={s.notice}>
                  <Ionicons name="information-circle-outline" size={20} color={BRAND} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.noticeText}>{placeError}</Text>
                    <View style={s.placeBtnRow}>
                      {lastPlaceArgs ? (
                        <Pressable
                          style={s.smallPillBtn}
                          onPress={() => runPlaceSearch(lastPlaceArgs)}
                        >
                          <Text style={s.smallPillText}>Retry</Text>
                        </Pressable>
                      ) : null}
                      {placePermissionBlocked ? (
                        <Pressable
                          style={s.smallPillBtn}
                          onPress={() => Linking.openSettings()}
                        >
                          <Text style={s.smallPillText}>Open Settings</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                </View>
              ) : null}

              {places.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ marginBottom: 12 }}
                  contentContainerStyle={{ gap: 8 }}
                >
                  {PLACE_CATEGORIES.map((cat) => {
                    const active = placeCategory === cat.id;
                    return (
                      <Pressable
                        key={cat.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        style={[s.chip, active && s.chipActive]}
                        onPress={() => setPlaceCategory(cat.id)}
                      >
                        <Text style={[s.chipText, active && s.chipTextActive]}>{cat.label}</Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              ) : null}

              {filteredPlaces.map(renderPlaceCard)}

              {places.length > 0 ? (
                <Pressable onPress={() => Linking.openURL(OSM_COPYRIGHT_URL)}>
                  <Text style={s.attribution}>
                    Distances are approximate. {OSM_ATTRIBUTION}.
                  </Text>
                </Pressable>
              ) : null}

              {!places.length && !placeBusy && !placeError ? (
                <EmptyState
                  icon="map-outline"
                  title="Explore your surroundings"
                  body="Search a city or tap Use current location to discover cafes, parks, and libraries within 4 km."
                />
              ) : null}
            </>
          ) : null}

          {tab === 'Events' ? (
            <>
              <View style={s.activityHero}>
                <Text style={s.activityEyebrow}>MEET AROUND WHAT YOU LOVE</Text>
                <Text style={s.activityHeroTitle}>Make a little plan.</Text>
                <Text style={s.activityHeroText}>Find a neighbour to share a walk, coffee, game night, or your next hobby.</Text>
              </View>
              <View style={s.partnerEventPanel}>
                <Text style={s.activityEyebrow}>CITY HIGHLIGHTS</Text>
                <Text style={s.partnerEventHeading}>Big plans, close by.</Text>
                <Text style={s.mutedLine}>Concerts, workshops, comedy and public events from event partners.</Text>
                <Field value={partnerCity || profile?.city || ''} onChangeText={setPartnerCity} placeholder="City" maxLength={80} />
                <View style={s.partnerEventFields}>
                  <View style={{ flex: 1 }}><Field value={partnerState} onChangeText={setPartnerState} placeholder="State (optional)" maxLength={80} /></View>
                  <View style={{ flex: 1 }}><Field value={partnerCountry} onChangeText={setPartnerCountry} placeholder="Country" maxLength={80} /></View>
                </View>
                <Text style={s.activityCategoryText}>WHEN</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
                  {[['today', 'Today'], ['tomorrow', 'Tomorrow'], ['this_weekend', 'This weekend'], ['this_week', 'This week'], ['this_month', 'This month'], ['next_month', 'Next month']].map(([value, label]) => <Pressable key={value} onPress={() => setPartnerWhen(value)} style={[s.chip, partnerWhen === value && s.chipActive]}><Text style={[s.chipText, partnerWhen === value && s.chipTextActive]}>{label}</Text></Pressable>)}
                </ScrollView>
                <Text style={s.activityCategoryText}>CATEGORY</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
                  {[['', 'Any'], ['music', 'Music'], ['workshops', 'Workshops'], ['sports', 'Sports'], ['arts', 'Arts'], ['comedy', 'Comedy'], ['festivals', 'Festivals'], ['food', 'Food']].map(([value, label]) => <Pressable key={value || 'any'} onPress={() => setPartnerCategory(value)} style={[s.chip, partnerCategory === value && s.chipActive]}><Text style={[s.chipText, partnerCategory === value && s.chipTextActive]}>{label}</Text></Pressable>)}
                </ScrollView>
                <Pressable onPress={() => setPartnerFreeOnly((value) => !value)} style={[s.chip, partnerFreeOnly && s.chipActive, { alignSelf: 'flex-start' }]}><Text style={[s.chipText, partnerFreeOnly && s.chipTextActive]}>{partnerFreeOnly ? '✓ Free events only' : 'Free events only'}</Text></Pressable>
                <ActionButton title={partnerBusy ? 'Finding events…' : 'Find public events'} icon="search-outline" disabled={partnerBusy} onPress={searchPartnerEvents} />
                {partnerError ? <Text style={s.errorText}>{partnerError}</Text> : null}
                {partnerSearched && !partnerBusy && !partnerError && !partnerEvents.length ? <Text style={s.mutedLine}>No public events matched those filters. Try a wider date or category.</Text> : null}
                {partnerEvents.map((item) => (
                  <View key={item.id} style={s.partnerEventCard}>
                    {item.image_url ? <Image source={{ uri: item.image_url }} style={s.partnerEventImage} resizeMode="cover" /> : <View style={[s.partnerEventImage, s.partnerEventImageFallback]}><Ionicons name="calendar-outline" size={28} color={BRAND} /></View>}
                    <Text style={s.activityCategoryText}>{item.source} · {item.category}</Text>
                    <Text style={s.cardTitle}>{item.title}</Text>
                    <Text style={s.mutedLine}>{item.starts_at ? new Date(item.starts_at).toLocaleString() : ''} · {item.venue_name} · {item.city}</Text>
                    {item.price_label ? <Text style={s.smallPillText}>{item.price_label}</Text> : null}
                    <ActionButton title={item.ticket_provider ? `Tickets · ${item.ticket_provider}` : 'View event'} icon="open-outline" secondary onPress={() => item.ticket_url && Linking.openURL(item.ticket_url)} />
                  </View>
                ))}
              </View>
              <View style={s.activityActionsRow}>
                <Text style={s.sectionTitle}>Local activities</Text>
                <ActionButton title={activityComposer ? 'Close' : 'Host activity'} icon={activityComposer ? 'close-outline' : 'add-outline'} secondary onPress={() => setActivityComposer((value) => !value)} />
              </View>
              {activityComposer ? (
                <View style={s.card}>
                  <Text style={s.cardTitle}>Start a neighbourhood plan</Text>
                  <Field value={activityTitle} onChangeText={setActivityTitle} placeholder="Activity name" maxLength={100} />
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, paddingVertical: 8 }}>
                    {ACTIVITY_CATEGORIES.map((item) => <Pressable key={item} onPress={() => setActivityType(item)} style={[s.chip, activityType === item && s.chipActive]}><Text style={[s.chipText, activityType === item && s.chipTextActive]}>{item}</Text></Pressable>)}
                  </ScrollView>
                  <Field value={activityDate} onChangeText={setActivityDate} placeholder="When: YYYY-MM-DD HH:MM" autoCapitalize="none" />
                  <Field value={activityVenue} onChangeText={setActivityVenue} placeholder="Public meeting place" maxLength={120} />
                  <Field value={activityCity || profile?.city || ''} onChangeText={setActivityCity} placeholder="City" maxLength={80} />
                  <Field value={activityDescription} onChangeText={setActivityDescription} placeholder="What should neighbours know?" multiline maxLength={1200} />
                  <ActionButton title={activityBusy ? 'Publishing…' : 'Publish activity'} icon="paper-plane-outline" disabled={activityBusy || !activityTitle.trim() || !activityVenue.trim() || !(activityCity || profile?.city || '').trim()} onPress={publishActivity} />
                  <Text style={s.mutedLine}>Visible to signed-in members. Choose a public meeting point.</Text>
                </View>
              ) : null}
              <Field value={activitySearch} onChangeText={setActivitySearch} placeholder="Search activities, interests, or places" />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }} contentContainerStyle={{ gap: 7 }}>
                {['All', ...ACTIVITY_CATEGORIES].map((item) => <Pressable key={item} onPress={() => setActivityCategory(item)} style={[s.chip, activityCategory === item && s.chipActive]}><Text style={[s.chipText, activityCategory === item && s.chipTextActive]}>{item}</Text></Pressable>)}
              </ScrollView>
              {activityError ? <View style={s.errorBox}><Text style={s.errorText}>{activityError}</Text><ActionButton title="Retry" icon="refresh-outline" secondary onPress={() => setActivityReload((value) => value + 1)} /></View> : null}
              {visibleActivities.map((item) => (
                <View key={item.id} style={s.activityCard}>
                  <View style={s.activityDateTile}><Text style={s.activityDateMonth}>{new Date(item.starts_at).toLocaleDateString(undefined, { month: 'short' })}</Text><Text style={s.activityDateDay}>{new Date(item.starts_at).getDate()}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.activityCategoryText}>{item.category}</Text>
                    <Text style={s.cardTitle}>{item.title}</Text>
                    <Text style={s.mutedLine}>{new Date(item.starts_at).toLocaleString()} · {item.venue_name} · {item.neighbourhood ? `${item.neighbourhood}, ` : ''}{item.city}</Text>
                    {item.description ? <Text style={s.paragraph}>{item.description}</Text> : null}
                    <View style={s.activityActionsRow}>
                      <ActionButton title={activityRsvps.has(item.id) ? 'You’re going' : 'I’m interested'} icon={activityRsvps.has(item.id) ? 'checkmark-circle-outline' : 'people-outline'} secondary={activityRsvps.has(item.id)} onPress={() => toggleActivityRsvp(item)} />
                      {item.creator_id === session?.user?.id ? <Pressable onPress={() => cancelActivity(item)}><Text style={s.smallPillText}>Cancel activity</Text></Pressable> : null}
                    </View>
                  </View>
                </View>
              ))}
              {!activityBusy && !activityError && visibleActivities.length === 0 ? (
                <EmptyState icon="calendar-outline" title={activities.length ? 'No activities match' : 'Start the first local plan'} body={activities.length ? 'Try another category or search.' : 'No member activities are posted yet. Host a real coffee catch-up, hobby session, or park walk for your neighbours.'} action={activities.length ? 'Clear filters' : 'Host an activity'} onAction={() => activities.length ? (setActivityCategory('All'), setActivitySearch('')) : setActivityComposer(true)} />
              ) : null}
              {activityBusy && !activities.length ? <ActivityIndicator color={BRAND} style={{ margin: 20 }} /> : null}
            </>
          ) : null}

          {tab === 'Friends' ? (
            <>
              <Text style={s.heading}>Friends</Text>
              <Text style={s.sectionTitle}>Incoming requests</Text>
              {requests.map((r) => (
                <View key={r.id} style={s.card}>
                  <Text style={s.cardTitle}>
                    {r.sender?.name || r.sender?.username || 'NearNest member'}
                  </Text>
                  <Text style={s.paragraph}>
                    {r.sender?.username ? `@${r.sender.username} · ` : ''}Wants to connect with you.
                  </Text>
                  <ActionButton
                    title="Accept request"
                    icon="checkmark-circle-outline"
                    onPress={() => respondRequest(r, true)}
                  />
                  <ActionButton
                    title="Decline"
                    icon="close-circle-outline"
                    secondary
                    onPress={() => respondRequest(r, false)}
                  />
                </View>
              ))}
              {!requests.length ? (
                <Text style={s.paragraph}>No pending requests right now.</Text>
              ) : null}

              <Text style={s.sectionTitle}>Your friends · {friends.length}</Text>
              {friends.map((f) => renderPerson(f, true))}
              {!friends.length ? (
                <EmptyState
                  icon="people-outline"
                  title="Your circle starts here"
                  body="Discover people and send friend requests. Accepted friends appear here."
                  action="Discover people"
                  onAction={() => setTab('Hosts')}
                />
              ) : null}
            </>
          ) : null}

          {tab === 'Messages' ? (
            <>
              <Text style={s.heading}>Messages</Text>
              <Text style={s.paragraph}>Conversations with your accepted friends.</Text>
              {friends.map((f) => (
                <Pressable key={f.id} style={s.card} onPress={() => openChat(f)}>
                  <View style={s.personRow}>
                    <View style={s.avatar}>
                      <Text style={s.avatarText}>
                        {(f.name || f.username || 'F').slice(0, 1).toUpperCase()}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.cardTitle}>{f.name || f.username || 'NearNest member'}</Text>
                      <Text style={s.mutedLine}>Tap to open conversation</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color={BRAND} />
                  </View>
                </Pressable>
              ))}
              {!friends.length ? (
                <EmptyState
                  icon="chatbubbles-outline"
                  title="No conversations yet"
                  body="Add neighbours and accept friend requests to start messaging."
                  action="Find people"
                  onAction={() => setTab('Hosts')}
                />
              ) : null}
            </>
          ) : null}

          {tab === 'Notifications' ? (
            <>
              <Text style={s.heading}>Notifications</Text>
              {notifications.length ? (
                notifications.map((n) => (
                  <Pressable
                    key={n.id}
                    style={[s.card, !n.read_at && s.unreadCard]}
                    onPress={() => openNotification(n)}
                  >
                    <Text style={s.cardTitle}>{n.title}</Text>
                    <Text style={s.paragraph}>{n.body}</Text>
                    <Text style={s.mutedLine}>
                      {new Date(n.created_at).toLocaleString()} {!n.read_at ? '· Unread' : ''}
                    </Text>
                  </Pressable>
                ))
              ) : (
                <EmptyState
                  icon="notifications-outline"
                  title="You're all caught up"
                  body="Friend requests and incoming messages will appear here. Push notifications require an Expo push-token backend."
                />
              )}
            </>
          ) : null}

          {tab === 'Profile' ? (
            <>
              <Text style={s.heading}>Your profile</Text>
              <Text style={s.paragraph}>
                Keep your details up to date so people in your neighbourhood can recognise you.
              </Text>
              <View style={[s.card, { alignItems: 'center' }]}>
                <View style={s.profileAvatarWrap}>
                  {profile?.avatar_url ? (
                    <Image source={{ uri: profile.avatar_url }} style={s.profileAvatarImg} onError={() => setProfile((current: any) => current ? { ...current, avatar_url: null } : current)} />
                  ) : (
                    <Text style={[s.avatarText, { fontSize: 28 }]}>
                      {(profile?.name || session.user.email || 'N').slice(0, 1).toUpperCase()}
                    </Text>
                  )}
                </View>
                <ActionButton
                  title={photoBusy ? 'Uploading photo…' : 'Change profile photo'}
                  icon="image-outline"
                  secondary
                  disabled={photoBusy}
                  onPress={pickAndUploadPhoto}
                />
              </View>
              <Field value={name} onChangeText={setName} placeholder="Full name" />
              <Field
                value={username}
                onChangeText={setUsername}
                placeholder="Username"
                autoCapitalize="none"
              />
              <Field
                value={bio}
                onChangeText={setBio}
                placeholder="A little about you"
                multiline
              />
              <Field value={city} onChangeText={setCity} placeholder="City" />
              <Field
                value={interestsText}
                onChangeText={setInterestsText}
                placeholder="Interests (comma-separated)"
              />

              <ActionButton
                title={busy ? 'Saving…' : 'Save profile'}
                icon="checkmark-circle-outline"
                onPress={saveProfile}
                disabled={busy}
              />

              <Text style={s.sectionTitle}>Your NearNest profile</Text>
              <Text style={s.paragraph}>Your city helps personalize event discovery. Precise device location is not requested.</Text>

              <ActionButton
                title="Sign out"
                icon="log-out-outline"
                secondary
                onPress={() => supabase?.auth.signOut()}
              />
            </>
          ) : null}
        </ScrollView>
      )}

      <View style={[s.nav, { paddingBottom: Math.max(12, insets.bottom + 6) }]}>
        {TABS.map((t) => {
          const isActive = tab === t.key;
          return (
            <Pressable
              key={t.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={t.label}
              onPress={() => setTab(t.key)}
              style={s.navItem}
            >
              <Ionicons
                name={(isActive ? t.active : t.icon) as any}
                size={22}
                color={isActive ? BRAND : '#98928A'}
              />
              <Text style={[s.navText, isActive && s.navActive]}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#101011' },
  center: { flex: 1, justifyContent: 'center', backgroundColor: '#101011' },
  auth: { padding: 24, justifyContent: 'center', flexGrow: 1 },
  brandMark: {
    width: 58,
    height: 58,
    borderRadius: 18,
    backgroundColor: BRAND,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 14,
  },
  brandMarkSmall: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: BRAND,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 11,
  },
  logo: { fontSize: 32, fontWeight: '800', color: BRAND, textAlign: 'center', marginBottom: 4 },
  logoSmall: { fontSize: 21, fontWeight: '800', color: BRAND },
  subtitleAuth: { color: '#B7B1A8', textAlign: 'center', marginBottom: 20, fontSize: 14 },
  headerSubtitle: { color: '#B7B1A8', fontSize: 12 },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: '#19191A',
    borderBottomWidth: 1,
    borderBottomColor: '#383638',
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: BRAND_TINT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadDot: {
    position: 'absolute',
    top: 9,
    right: 9,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FF775F',
  },
  content: { flex: 1, paddingHorizontal: 16, paddingTop: 14 },
  eyebrow: { marginTop: 6, color: '#B7B1A8', fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  hero: { fontSize: 30, lineHeight: 36, fontWeight: '800', color: '#F2EFE8', marginTop: 8, marginBottom: 8 },
  heading: { fontSize: 23, fontWeight: '800', color: '#F2EFE8', marginBottom: 8, marginTop: 4 },
  paragraph: { fontSize: 14, lineHeight: 20, color: '#B7B1A8', marginBottom: 12 },
  input: {
    backgroundColor: '#19191A',
    borderWidth: 1,
    borderColor: '#484546',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    color: '#F2EFE8',
    marginBottom: 10,
    minHeight: 46,
  },
  button: {
    backgroundColor: BRAND,
    minHeight: 46,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
    flexDirection: 'row',
  },
  buttonSecondary: { backgroundColor: BRAND_TINT, borderWidth: 1, borderColor: '#484546' },
  buttonDisabled: { opacity: 0.6 },
  pressed: { opacity: 0.86 },
  buttonText: { color: '#19191A', fontWeight: '700', fontSize: 14 },
  card: {
    backgroundColor: '#19191A',
    padding: 15,
    borderRadius: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#383638',
  },
  unreadCard: { borderColor: '#7B547C', backgroundColor: '#FAF9FE' },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#F2EFE8', marginBottom: 4 },
  muted: { color: '#B7B1A8', textAlign: 'center', marginTop: 10, fontSize: 12, lineHeight: 18 },
  mutedLine: { color: '#B7B1A8', fontSize: 12, marginTop: 2 },
  sectionHint: { fontSize: 12, color: '#B7B1A8', marginBottom: 12, fontWeight: '600', lineHeight: 18 },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: '#F2EFE8', marginTop: 12, marginBottom: 10 },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 11, marginBottom: 10 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: BRAND_TINT,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: { width: 44, height: 44, borderRadius: 14 },
  profileAvatarWrap: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: BRAND_TINT,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginBottom: 12,
  },
  profileAvatarImg: { width: 76, height: 76, borderRadius: 38 },
  avatarText: { fontSize: 19, fontWeight: '800', color: BRAND },
  quickGrid: { gap: 10, marginTop: 8, marginBottom: 14 },
  quickCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#19191A',
    padding: 13,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: '#383638',
    gap: 11,
    minHeight: 60,
  },
  quickIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  quickLabel: { flex: 1, fontSize: 14, fontWeight: '700', color: '#F2EFE8' },
  activityHero: { backgroundColor: '#ED69F5', padding: 20, borderRadius: 18, marginBottom: 12 },
  activityEyebrow: { color: '#D9F36B', fontSize: 10, fontWeight: '800', letterSpacing: 1.3, marginBottom: 7 },
  activityHeroTitle: { color: '#19191A', fontSize: 29, fontWeight: '800', letterSpacing: -0.7 },
  activityHeroText: { color: '#D2CCC4', fontSize: 14, lineHeight: 20, marginTop: 7 },
  partnerEventPanel: { padding: 16, borderRadius: 18, borderWidth: 1, borderColor: '#383638', backgroundColor: '#19191A', gap: 9, marginBottom: 16 },
  partnerEventHeading: { color: '#F2EFE8', fontSize: 23, fontWeight: '800', letterSpacing: -0.5 },
  partnerEventFields: { flexDirection: 'row', gap: 8 },
  partnerEventCard: { padding: 12, borderRadius: 15, borderWidth: 1, borderColor: '#383638', backgroundColor: '#19191A', gap: 8, marginTop: 8 },
  partnerEventImage: { width: '100%', height: 150, borderRadius: 11, backgroundColor: '#292425' },
  partnerEventImageFallback: { alignItems: 'center', justifyContent: 'center' },
  activityActionsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  activityCard: { flexDirection: 'row', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: '#383638', backgroundColor: '#19191A', marginBottom: 10 },
  activityDateTile: { width: 52, height: 58, borderRadius: 13, backgroundColor: '#302432', alignItems: 'center', justifyContent: 'center' },
  activityDateMonth: { color: BRAND, fontSize: 11, fontWeight: '800', textTransform: 'uppercase' },
  activityDateDay: { color: '#F2EFE8', fontSize: 22, fontWeight: '800' },
  activityCategoryText: { color: BRAND, fontSize: 10, fontWeight: '800', letterSpacing: 1, marginBottom: 4, textTransform: 'uppercase' },
  empty: {
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 24,
    backgroundColor: '#19191A',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#383638',
    marginBottom: 14,
  },
  emptyTitle: { fontSize: 17, fontWeight: '800', color: '#F2EFE8', marginTop: 10, textAlign: 'center' },
  emptyBody: { fontSize: 13, lineHeight: 19, color: '#B7B1A8', textAlign: 'center', marginTop: 6, marginBottom: 14 },
  nav: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingTop: 8,
    backgroundColor: '#19191A',
    borderTopWidth: 1,
    borderTopColor: '#383638',
  },
  navItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 48 },
  navText: { fontSize: 10, color: '#98928A', fontWeight: '600' },
  navActive: { color: BRAND, fontWeight: '700' },
  errorBox: {
    backgroundColor: '#321F1D',
    padding: 12,
    borderRadius: 12,
    marginBottom: 12,
    borderColor: '#774039',
    borderWidth: 1,
  },
  errorText: { color: '#FFB6AD', fontSize: 13, marginVertical: 5, lineHeight: 18 },
  notice: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: BRAND_TINT,
    padding: 12,
    borderRadius: 12,
    marginBottom: 12,
  },
  noticeText: { color: '#F2C7F5', fontSize: 13, lineHeight: 18 },
  placeIcon: {
    width: 44,
    height: 44,
    borderRadius: 13,
    backgroundColor: BRAND_TINT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconTap: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  placeBtnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  smallPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 38,
    borderRadius: 9,
    backgroundColor: '#101011',
    borderWidth: 1,
    borderColor: '#383638',
  },
  smallPillText: { fontSize: 12, fontWeight: '700', color: BRAND },
  chip: {
    minHeight: 38,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#19191A',
    borderWidth: 1,
    borderColor: '#484546',
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: BRAND, borderColor: BRAND },
  chipText: { fontSize: 13, fontWeight: '600', color: '#B7B1A8' },
  chipTextActive: { color: '#19191A' },
  attribution: { fontSize: 12, color: '#B7B1A8', textAlign: 'center', marginVertical: 8, textDecorationLine: 'underline' },
  chatHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#19191A',
    borderBottomWidth: 1,
    borderBottomColor: '#383638',
  },
  chatTitle: { fontSize: 17, fontWeight: '800', color: '#F2EFE8' },
  bubble: {
    alignSelf: 'flex-start',
    backgroundColor: '#19191A',
    borderWidth: 1,
    borderColor: '#383638',
    padding: 12,
    borderRadius: 14,
    maxWidth: '84%',
    marginBottom: 8,
  },
  mine: { alignSelf: 'flex-end', backgroundColor: BRAND, borderColor: BRAND },
  tiny: { fontSize: 10, color: '#98928A', marginTop: 4 },
  sendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 8,
    backgroundColor: '#19191A',
    borderTopWidth: 1,
    borderTopColor: '#383638',
  },
  sendIcon: {
    backgroundColor: BRAND,
    width: 46,
    height: 46,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
});
