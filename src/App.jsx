import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "./lib/supabase";
import EventsPage from "./EventsPage";
import PublicDiscoverPage from "./PublicDiscoverPage";
import {
  OSM_ATTRIBUTION,
  OSM_COPYRIGHT_URL,
  PLACE_CATEGORIES,
  buildOsmMapUrl,
  fetchNearbyPlaces,
  formatDistance,
  geocodeLocation,
  isValidCoord,
} from "./lib/places";
import {
  getSavedPlaces,
  isNeighbourhoodMatch,
  toggleSavedPlaceList,
} from "./lib/community";
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  CalendarDays,
  Check,
  ChevronRight,
  Compass,
  Copy,
  ExternalLink,
  Heart,
  Home,
  LogOut,
  MapPin,
  Menu,
  MessageCircle,
  Navigation,
  RefreshCw,
  Search,
  Send,
  Share2,
  UserCheck,
  UserPlus,
  UserRound,
  Users,
  X,
} from "lucide-react";
import "./App.css";

const NAVIGATION = [
  { name: "Discover", icon: Home },
  { name: "Hosts", icon: Compass },
  { name: "Activities", icon: CalendarDays },
  { name: "Friends", icon: Users },
  { name: "Messages", icon: MessageCircle },
  { name: "Profile", icon: UserRound },
];

export default function App() {
  const initialUrl = new URL(window.location.href);
  const initialAuth = initialUrl.pathname === "/auth";
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState(initialUrl.searchParams.get("mode") === "signup" ? "signup" : "login");
  const [organizerIntent, setOrganizerIntent] = useState(initialUrl.searchParams.get("intent") === "organizer");
  const [showAuth, setShowAuth] = useState(initialAuth);
  const [publicPage, setPublicPage] = useState("discover");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authName, setAuthName] = useState("");
  const [authCity, setAuthCity] = useState("");
  const [authInterests, setAuthInterests] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");

  const [profile, setProfile] = useState(null);
  const [profileBusy, setProfileBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);

  const [active, setActive] = useState("Discover");
  const [menuOpen, setMenuOpen] = useState(false);
  const [notice, setNotice] = useState(null);
  const noticeTimerRef = useRef(null);

  // Places discovery state
  const [places, setPlaces] = useState([]);
  const [placeQuery, setPlaceQuery] = useState("");
  const [placeFilter, setPlaceFilter] = useState("");
  const [placeCategory, setPlaceCategory] = useState("all");
  const [placeBusy, setPlaceBusy] = useState(false);
  const [placeError, setPlaceError] = useState("");
  const [placeStatus, setPlaceStatus] = useState(
    "Search a city or neighbourhood, or tap Use current location to find real mapped places."
  );
  const [placeCoords, setPlaceCoords] = useState(null);
  const [lastSearchContext, setLastSearchContext] = useState(null);
  const placeAbortRef = useRef(null);
  const placeReqSeqRef = useRef(0);

  // Community, friends, requests, messages, notifications
  const [communityPeople, setCommunityPeople] = useState([]);
  const [friends, setFriends] = useState([]);
  const [incomingRequests, setIncomingRequests] = useState([]);
  const [outgoingIds, setOutgoingIds] = useState([]);
  const [peopleQuery, setPeopleQuery] = useState("");
  const [communityBusy, setCommunityBusy] = useState(false);
  const [communityError, setCommunityError] = useState("");
  const [actionBusyId, setActionBusyId] = useState(null);

  const [selectedChat, setSelectedChat] = useState(null);
  const [chatMessages, setChatMessages] = useState([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState("");
  const [messageInput, setMessageInput] = useState("");
  const [sendingMessage, setSendingMessage] = useState(false);

  const [notifications, setNotifications] = useState([]);
  const [notifBusy, setNotifBusy] = useState(false);
  const [notifError, setNotifError] = useState("");

  const showNotice = useCallback((text, tone = "default") => {
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    setNotice({ text, tone });
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 4000);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
      if (placeAbortRef.current) placeAbortRef.current.abort();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Auth lifecycle
  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) setAuthError(error.message);
      setSession(data?.session ?? null);
      setAuthLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      if (!nextSession) {
        setProfile(null);
        setCommunityPeople([]);
        setFriends([]);
        setIncomingRequests([]);
        setOutgoingIds([]);
        setNotifications([]);
        setSelectedChat(null);
        setChatMessages([]);
      }
    });
    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const userId = session?.user?.id || null;

  // Load current user's profile
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      setProfileBusy(true);
      const user = session.user;
      const fallbackName =
        user.user_metadata?.name || user.email?.split("@")[0] || "NearNest member";
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", userId)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        showNotice(`Profile load failed: ${error.message}`, "error");
        setProfileBusy(false);
        return;
      }
      if (!data) {
        const { data: created, error: createError } = await supabase
          .from("profiles")
          .upsert({
            id: userId,
            name: fallbackName,
            city: user.user_metadata?.city || null,
            interests: Array.isArray(user.user_metadata?.interests) ? user.user_metadata.interests : [],
          }, { onConflict: "id" })
          .select()
          .single();
        if (!cancelled) {
          if (createError) showNotice(`Profile setup failed: ${createError.message}`, "error");
          else setProfile(created);
          setProfileBusy(false);
        }
      } else {
        setProfile(data);
        setProfileBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, session?.user, showNotice]);

  // Load community members, friend requests, and accepted friendships
  const loadCommunity = useCallback(async () => {
    if (!userId) return;
    setCommunityBusy(true);
    setCommunityError("");
    try {
      const [profilesRes, incomingRes, outgoingRes, friendsRes, locRes] = await Promise.all([
        supabase
          .from("profiles")
          .select("id,name,username,city,neighbourhood,bio,avatar_url,interests,settings,location_sharing")
          .neq("id", userId)
          .order("updated_at", { ascending: false })
          .limit(100),
        supabase
          .from("friend_requests")
          .select("id,sender_id,receiver_id,status,created_at")
          .eq("receiver_id", userId)
          .eq("status", "pending")
          .order("created_at", { ascending: false }),
        supabase
          .from("friend_requests")
          .select("id,receiver_id,status")
          .eq("sender_id", userId)
          .eq("status", "pending"),
        supabase
          .from("friendships")
          .select("friend_id,created_at")
          .eq("user_id", userId)
          .order("created_at", { ascending: false }),
        supabase
          .from("user_locations")
          .select("user_id,latitude,longitude,updated_at"),
      ]);

      const err =
        profilesRes.error || incomingRes.error || outgoingRes.error || friendsRes.error;
      if (err) throw err;

      const sharedLocById = new Map(
        (locRes.data || [])
          .filter((l) => isValidCoord(Number(l.latitude), Number(l.longitude)))
          .map((l) => [l.user_id, l])
      );

      const allPeople = profilesRes.data || [];
      const peopleById = new Map(allPeople.map((p) => [p.id, p]));

      // If any incoming requester or friend isn't in the top 100 profiles, fetch them specifically
      const incomingRaw = incomingRes.data || [];
      const friendLinks = friendsRes.data || [];
      const missingIds = [
        ...incomingRaw.map((r) => r.sender_id),
        ...friendLinks.map((f) => f.friend_id),
      ].filter((id) => id && !peopleById.has(id));

      if (missingIds.length) {
        const { data: extra } = await supabase
          .from("profiles")
          .select("id,name,username,city,neighbourhood,bio,avatar_url,interests,settings,location_sharing")
          .in("id", [...new Set(missingIds)]);
        for (const p of extra || []) {
          peopleById.set(p.id, p);
        }
      }

      setCommunityPeople(allPeople);
      setIncomingRequests(
        incomingRaw.map((r) => ({
          ...r,
          sender: peopleById.get(r.sender_id) || { id: r.sender_id, name: "NearNest member" },
        }))
      );
      setOutgoingIds((outgoingRes.data || []).map((r) => r.receiver_id));
      setFriends(
        friendLinks
          .map((f) => {
            const person = peopleById.get(f.friend_id);
            return person
              ? {
                  ...person,
                  friendSince: f.created_at,
                  hasSharedLocation: sharedLocById.has(person.id),
                }
              : null;
          })
          .filter(Boolean)
      );
    } catch (err) {
      setCommunityError(err?.message || "Could not load community connections.");
    } finally {
      setCommunityBusy(false);
    }
  }, [userId]);

  const loadNotifications = useCallback(async () => {
    if (!userId) return;
    setNotifBusy(true);
    setNotifError("");
    try {
      const { data, error } = await supabase
        .from("notifications")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      setNotifications(data || []);
    } catch (err) {
      setNotifError(err?.message || "Could not load notifications.");
    } finally {
      setNotifBusy(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      loadCommunity();
      loadNotifications();
    });

    const notifChannel = supabase
      .channel(`web-notifs-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          if (payload.new) {
            setNotifications((prev) =>
              prev.some((n) => n.id === payload.new.id) ? prev : [payload.new, ...prev]
            );
            if (payload.new.type === "friend_request" || payload.new.type === "friend_accepted") {
              loadCommunity();
            }
          }
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(notifChannel);
    };
  }, [userId, loadCommunity, loadNotifications]);

  // Realtime chat subscription when a friend chat is open
  useEffect(() => {
    if (!userId || !selectedChat?.id) return;
    const otherId = selectedChat.id;
    let cancelled = false;

    (async () => {
      setChatBusy(true);
      setChatError("");
      const { data, error } = await supabase
        .from("messages")
        .select("id,sender_id,receiver_id,content,read_at,created_at")
        .or(
          `and(sender_id.eq.${userId},receiver_id.eq.${otherId}),and(sender_id.eq.${otherId},receiver_id.eq.${userId})`
        )
        .order("created_at", { ascending: true })
        .limit(300);

      if (cancelled) return;
      if (error) {
        setChatError(error.message);
      } else {
        setChatMessages(data || []);
        await supabase
          .from("messages")
          .update({ read_at: new Date().toISOString() })
          .eq("sender_id", otherId)
          .eq("receiver_id", userId)
          .is("read_at", null);
      }
      setChatBusy(false);
    })();

    const channelName = `web-chat-${[userId, otherId].sort().join("-")}`;
    const chatChannel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        (payload) => {
          const msg = payload.new;
          const belongs =
            (msg.sender_id === userId && msg.receiver_id === otherId) ||
            (msg.sender_id === otherId && msg.receiver_id === userId);
          if (!belongs) return;
          setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
          if (msg.sender_id === otherId && !msg.read_at) {
            supabase
              .from("messages")
              .update({ read_at: new Date().toISOString() })
              .eq("id", msg.id)
              .then(() => {});
          }
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(chatChannel);
    };
  }, [userId, selectedChat?.id]);

  // Derived collections
  const savedPlaces = useMemo(() => getSavedPlaces(profile), [profile]);
  const savedIds = useMemo(() => new Set(savedPlaces.map((p) => p.id)), [savedPlaces]);
  const friendIds = useMemo(() => new Set(friends.map((f) => f.id)), [friends]);
  const incomingSenderIds = useMemo(
    () => new Map(incomingRequests.map((r) => [r.sender_id, r])),
    [incomingRequests]
  );
  const outgoingSet = useMemo(() => new Set(outgoingIds), [outgoingIds]);
  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !n.read_at).length,
    [notifications]
  );

  const filteredPlaces = useMemo(() => {
    const q = placeFilter.trim().toLowerCase();
    return places.filter((place) => {
      if (placeCategory !== "all" && place.categoryGroup !== placeCategory) return false;
      if (!q) return true;
      return `${place.name} ${place.rawType}`.toLowerCase().includes(q);
    });
  }, [places, placeCategory, placeFilter]);

  const filteredPeople = useMemo(() => {
    const q = peopleQuery.trim().toLowerCase();
    return communityPeople.filter((person) => {
      if (friendIds.has(person.id)) return false;
      if (!q) return true;
      const interests = Array.isArray(person.interests) ? person.interests.join(" ") : "";
      return `${person.name || ""} ${person.username || ""} ${person.city || ""} ${person.neighbourhood || ""} ${interests}`
        .toLowerCase()
        .includes(q);
    });
  }, [communityPeople, friendIds, peopleQuery]);

  const neighbourhoodPeers = useMemo(
    () => communityPeople.filter((p) => isNeighbourhoodMatch(p, profile?.city)),
    [communityPeople, profile?.city]
  );

  // Actions
  function getAuthErrorMessage(error) {
    const message = error?.message || "Authentication failed. Please try again.";
    if (error?.name === "TypeError" || /failed to fetch|networkerror|load failed/i.test(message)) {
      return "NearNest could not reach Supabase. Check your internet connection and that the Supabase project is active. Confirm VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY belong to the same project, then restart the dev server after changing .env.";
    }
    return message;
  }

  async function submitAuth(event) {
    event.preventDefault();
    setAuthError("");
    setAuthBusy(true);
    try {
      if (authMode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: authEmail.trim(),
          password: authPassword,
          options: {
            data: {
              name: authName.trim(),
              city: authCity.trim(),
              interests: authInterests.split(",").map((value) => value.trim()).filter(Boolean).slice(0, 8),
              account_type: organizerIntent ? "organizer" : "member",
            },
            emailRedirectTo: window.location.origin,
          },
        });
        if (error) throw error;
        if (!data.session) {
          const localPreview = ["localhost", "127.0.0.1"].includes(window.location.hostname);
          setAuthError(localPreview
            ? "Account created. Open the confirmation email on this same laptop while NearNest is open. A phone cannot open this laptop’s localhost address; use the live website or a laptop network address to confirm on your phone."
            : "Account created. Check your inbox and open the confirmation link to finish signing in.");
        } else {
          showNotice("Welcome to NearNest!");
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: authEmail.trim(),
          password: authPassword,
        });
        if (error) throw error;
      }
    } catch (error) {
      setAuthError(getAuthErrorMessage(error));
    } finally {
      setAuthBusy(false);
    }
  }

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) showNotice(error.message, "error");
    else {
      setActive("Discover");
      showNotice("Signed out.");
    }
  }

  function navigate(page) {
    setActive(page);
    if (page !== "Messages") setSelectedChat(null);
    setMenuOpen(false);
  }

  function openAuth(mode = "login", organizer = false) {
    setAuthMode(mode);
    setOrganizerIntent(organizer);
    setAuthError("");
    setShowAuth(true);
    const query = new URLSearchParams({ mode, ...(organizer ? { intent: "organizer" } : {}) });
    window.history.pushState({}, "", `/auth?${query.toString()}`);
    window.scrollTo(0, 0);
  }

  function openPublicPage(page) {
    const path = page === "discover" ? "/discover" : "/";
    setPublicPage("discover");
    setShowAuth(false);
    window.history.pushState({}, "", path);
    window.scrollTo(0, 0);
  }

  useEffect(() => {
    function syncRoute() {
      const url = new URL(window.location.href);
      const authRoute = url.pathname === "/auth";
      setShowAuth(authRoute);
      setPublicPage("discover");
      setAuthMode(url.searchParams.get("mode") === "signup" ? "signup" : "login");
      setOrganizerIntent(url.searchParams.get("intent") === "organizer");
    }
    window.addEventListener("popstate", syncRoute);
    return () => window.removeEventListener("popstate", syncRoute);
  }, []);

  async function toggleFavorite(place) {
    if (!userId || !profile) return;
    const prevSettings = profile.settings || {};
    const nextSaved = toggleSavedPlaceList(savedPlaces, place);
    const nextSettings = { ...prevSettings, saved_places: nextSaved };

    // Optimistic update
    setProfile((old) => (old ? { ...old, settings: nextSettings } : old));

    const { data, error } = await supabase
      .from("profiles")
      .update({ settings: nextSettings, updated_at: new Date().toISOString() })
      .eq("id", userId)
      .select()
      .single();

    if (error) {
      setProfile((old) => (old ? { ...old, settings: prevSettings } : old));
      showNotice(`Could not update saved places: ${error.message}`, "error");
    } else {
      setProfile(data);
      const removed = savedIds.has(place.id);
      showNotice(removed ? `Removed ${place.name} from saved places.` : `Saved ${place.name}.`);
    }
  }

  async function saveProfile(event) {
    event.preventDefault();
    if (!userId) return;
    setProfileBusy(true);
    const form = new FormData(event.currentTarget);
    const rawUsername = String(form.get("username") || "")
      .trim()
      .replace(/^@/, "")
      .toLowerCase();

    if (rawUsername && rawUsername.length < 3) {
      showNotice("Username must be at least 3 characters.", "error");
      setProfileBusy(false);
      return;
    }

    const nextSettings = {
      ...(profile?.settings || {}),
      location_visibility: "none",
    };

    const updates = {
      id: userId,
      name: String(form.get("profileName") || "").trim(),
      username: rawUsername || null,
      bio: String(form.get("bio") || "").trim(),
      city: String(form.get("city") || "").trim() || null,
      neighbourhood: null,
      interests: String(form.get("interests") || "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, 12),
      location_sharing: false,
      completed_onboarding: true,
      settings: nextSettings,
      updated_at: new Date().toISOString(),
    };

    const profileUpdates = { ...updates };
    delete profileUpdates.id;
    let { data, error } = await supabase.from("profiles").update(profileUpdates).eq("id", userId).select().maybeSingle();
    if (!error && !data) {
      const inserted = await supabase.from("profiles").insert(updates).select().single();
      data = inserted.data;
      error = inserted.error;
    }
    if (error) {
      showNotice(`Couldn't save profile: ${error.message}`, "error");
      setProfileBusy(false);
      return;
    }

    setProfile(data);
    setProfileBusy(false);
    showNotice("Profile and city preferences saved.");
  }

  async function uploadProfilePhoto(event) {
    const file = event.target.files?.[0];
    if (!file || !userId) return;
    if (!file.type.startsWith("image/")) {
      showNotice("Please choose an image file.", "error");
      event.target.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showNotice("Please choose an image smaller than 5 MB.", "error");
      event.target.value = "";
      return;
    }
    setPhotoBusy(true);
    const extension = (file.name.split(".").pop() || "jpg")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    const path = `${userId}/avatar-${Date.now()}.${extension || "jpg"}`;
    const { error: uploadError } = await supabase.storage
      .from("profile-photos")
      .upload(path, file, { upsert: true, contentType: file.type });
    if (uploadError) {
      showNotice(
        `Photo upload failed: ${uploadError.message}. Verify the profile-photos bucket exists in Supabase Storage.`,
        "error"
      );
      setPhotoBusy(false);
      event.target.value = "";
      return;
    }
    const { data: urlData } = supabase.storage.from("profile-photos").getPublicUrl(path);
    let { data, error } = await supabase.from("profiles")
      .update({ avatar_url: urlData.publicUrl, updated_at: new Date().toISOString() })
      .eq("id", userId).select().maybeSingle();
    if (!error && !data) {
      const inserted = await supabase.from("profiles").insert({ id: userId, avatar_url: urlData.publicUrl }).select().single();
      data = inserted.data;
      error = inserted.error;
    }
    if (error) showNotice(`Photo uploaded, but profile update failed: ${error.message}`, "error");
    else {
      setProfile(data);
      showNotice("Profile photo updated.");
    }
    setPhotoBusy(false);
    event.target.value = "";
  }

  // Places search with cancellation & stale-request guard
  async function runPlaceSearch({ queryText, coords }) {
    if (placeAbortRef.current) placeAbortRef.current.abort();
    const controller = new AbortController();
    placeAbortRef.current = controller;
    const reqId = ++placeReqSeqRef.current;

    setPlaceBusy(true);
    setPlaceError("");
    setLastSearchContext({ queryText, coords });

    try {
      let targetLat = coords?.lat;
      let targetLon = coords?.lon;
      let label = coords?.label || "your current location";

      if (queryText) {
        setPlaceStatus(`Finding "${queryText}"…`);
        const geo = await geocodeLocation(queryText, { signal: controller.signal });
        if (reqId !== placeReqSeqRef.current) return;
        targetLat = geo.lat;
        targetLon = geo.lon;
        label = geo.label;
      }

      if (!isValidCoord(targetLat, targetLon)) {
        throw new Error("Could not determine valid coordinates for that search.");
      }

      setPlaceCoords({ lat: targetLat, lon: targetLon });
      setPlaceStatus(`Searching OpenStreetMap near ${label}…`);

      const live = await fetchNearbyPlaces(targetLat, targetLon, {
        signal: controller.signal,
        radiusMeters: 4000,
      });
      if (reqId !== placeReqSeqRef.current) return;

      setPlaces(live);
      setPlaceStatus(
        live.length
          ? `Showing ${live.length} mapped places within 4 km of ${label}.`
          : `No mapped places found within 4 km of ${label}. Try a nearby neighbourhood or town.`
      );
    } catch (err) {
      if (err?.name === "AbortError" || reqId !== placeReqSeqRef.current) return;
      const msg = err?.message || "Could not load nearby places.";
      setPlaceError(msg);
      setPlaceStatus(msg);
    } finally {
      if (reqId === placeReqSeqRef.current) {
        setPlaceBusy(false);
      }
    }
  }

  function handlePlaceQuerySubmit(event) {
    event.preventDefault();
    const q = placeQuery.trim();
    if (!q) {
      setPlaceError("Enter a city, neighbourhood, or landmark first, or tap Use current location.");
      return;
    }
    runPlaceSearch({ queryText: q });
  }

  function handleUseCurrentLocation() {
    if (!window.isSecureContext) {
      const msg =
        "Browser location requires HTTPS (or localhost). Search by city or neighbourhood above instead.";
      setPlaceError(msg);
      setPlaceStatus(msg);
      return;
    }
    if (!navigator.geolocation) {
      const msg = "This browser does not support geolocation. Search by city or neighbourhood instead.";
      setPlaceError(msg);
      setPlaceStatus(msg);
      return;
    }
    if (placeAbortRef.current) placeAbortRef.current.abort();
    const reqId = ++placeReqSeqRef.current;

    setPlaceBusy(true);
    setPlaceError("");
    setPlaceStatus("Waiting for browser location permission…");

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (reqId !== placeReqSeqRef.current) return;
        runPlaceSearch({
          coords: {
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            label: "your current location",
          },
        });
      },
      (err) => {
        if (reqId !== placeReqSeqRef.current) return;
        setPlaceBusy(false);
        const msg =
          err.code === 1
            ? "Location permission was denied. Enable it in browser site settings, or search by city above."
            : err.code === 3
            ? "Location request timed out. Try again or search by city above."
            : "Could not read your location right now. Check device location services or search by city.";
        setPlaceError(msg);
        setPlaceStatus(msg);
      },
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 }
    );
  }

  // Friend requests & messaging actions
  async function sendFriendRequest(person) {
    if (!userId) return;
    if (outgoingSet.has(person.id)) {
      showNotice("You already have a pending request with this member.");
      return;
    }
    setActionBusyId(person.id);
    const { error } = await supabase
      .from("friend_requests")
      .insert({ sender_id: userId, receiver_id: person.id, status: "pending" });
    setActionBusyId(null);
    if (error) {
      showNotice(`Friend request failed: ${error.message}`, "error");
    } else {
      setOutgoingIds((prev) => [...prev, person.id]);
      showNotice(`Friend request sent to ${person.name || person.username || "member"}.`);
      loadCommunity();
    }
  }

  async function respondToRequest(req, accept) {
    if (!userId) return;
    setActionBusyId(req.id);
    try {
      const { error: updateErr } = await supabase
        .from("friend_requests")
        .update({ status: accept ? "accepted" : "rejected", updated_at: new Date().toISOString() })
        .eq("id", req.id)
        .eq("receiver_id", userId);
      if (updateErr) throw updateErr;

      if (accept) {
        const { error: linkErr } = await supabase
          .from("friendships")
          .upsert(
            [
              { user_id: userId, friend_id: req.sender_id },
              { user_id: req.sender_id, friend_id: userId },
            ],
            { onConflict: "user_id,friend_id", ignoreDuplicates: true }
          );
        if (linkErr) throw linkErr;
      }
      showNotice(accept ? "Friend request accepted." : "Friend request declined.");
      await loadCommunity();
    } catch (err) {
      showNotice(`Could not update request: ${err?.message || "Please try again."}`, "error");
    } finally {
      setActionBusyId(null);
    }
  }

  async function sendMessage(event) {
    event.preventDefault();
    const text = messageInput.trim();
    if (!text || !selectedChat || !userId || sendingMessage) return;
    if (text.length > 4000) {
      showNotice("Message must be 4,000 characters or fewer.", "error");
      return;
    }
    setSendingMessage(true);
    setMessageInput("");
    const { data, error } = await supabase
      .from("messages")
      .insert({ sender_id: userId, receiver_id: selectedChat.id, content: text })
      .select()
      .single();
    setSendingMessage(false);
    if (error) {
      setMessageInput(text);
      showNotice(`Message failed: ${error.message}`, "error");
    } else if (data) {
      setChatMessages((prev) => (prev.some((m) => m.id === data.id) ? prev : [...prev, data]));
    }
  }

  async function openNotification(notif) {
    if (!notif.read_at && userId) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === notif.id ? { ...n, read_at: new Date().toISOString() } : n))
      );
      await supabase
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("id", notif.id)
        .eq("user_id", userId);
    }
    if (notif.type === "friend_request" || notif.type === "friend_accepted") {
      navigate("Friends");
    } else if (notif.type === "message") {
      navigate("Messages");
    }
  }

  async function markAllNotificationsRead() {
    if (!userId || !unreadNotifCount) return;
    const now = new Date().toISOString();
    setNotifications((prev) => prev.map((n) => ({ ...n, read_at: n.read_at || now })));
    const { error } = await supabase
      .from("notifications")
      .update({ read_at: now })
      .eq("user_id", userId)
      .is("read_at", null);
    if (error) showNotice(`Could not mark notifications read: ${error.message}`, "error");
  }

  async function shareOrCopyPlace(place) {
    const mapUrl = buildOsmMapUrl(place.lat, place.lon);
    if (!mapUrl) {
      showNotice("Map coordinates unavailable for this place.", "error");
      return;
    }
    const shareText = `Want to meet at ${place.name}? ${mapUrl}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: `Meet at ${place.name}`, text: shareText, url: mapUrl });
        return;
      } catch (err) {
        if (err?.name === "AbortError") return;
      }
    }
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(shareText);
        showNotice(`Copied meet-up link for ${place.name}.`);
        return;
      } catch {
        // Fallback below
      }
    }
    showNotice(mapUrl);
  }

  if (authLoading) {
    return (
      <div className="auth-page" role="status" aria-live="polite">
        <p className="subtitle">Loading NearNest…</p>
      </div>
    );
  }

  if (!session && !showAuth) {
    const isDiscover = publicPage === "discover";
    return (
      <main className="public-site">
        <header className="public-nav">
          <button type="button" className="public-brand" onClick={() => openPublicPage("discover")} aria-label="NearNest home">
              <span className="public-brand-mark"><CalendarDays size={19} /></span><span>NearNest</span>
          </button>
          <nav aria-label="Public navigation">
            <button className={isDiscover ? "selected" : ""} onClick={() => openPublicPage("discover")}>Discover</button>
            <a href="#how-it-works">How it works</a>
            <button onClick={() => openAuth("signup", true)}>For organizers</button>
          </nav>
          <div className="public-nav-actions">
            <button className="public-signin" onClick={() => openAuth("login")}>Sign in</button>
            <button className="public-host" onClick={() => openAuth("signup", true)}>Host an event <ChevronRight size={16} /></button>
          </div>
        </header>

        {isDiscover ? (
          <PublicDiscoverPage profile={profile} />
        ) : (
          <>
            <section className="landing-hero">
              <div className="landing-copy">
                <span className="public-kicker"><i /> FIND YOUR PEOPLE. FIND YOUR PLACE.</span>
                <h1>Your neighbourhood<br />has <em>plans.</em></h1>
                <p>Discover events and places you’ll love, meet neighbours with the same interests, and turn “we should” into a real plan.</p>
                <div className="landing-actions"><button className="public-cta" onClick={() => openPublicPage("discover")}>Explore NearNest <ChevronRight size={18} /></button><button className="public-text-link" onClick={() => openAuth("signup", true)}>Bring people together <ArrowLeft size={16} /></button></div>
                <div className="landing-proof"><span className="proof-dots" aria-hidden="true"><i>N</i><i>+</i><i>✳</i></span><span>Real places · Local plans · Your choice to connect</span></div>
              </div>
              <div className="landing-art" aria-label="NearNest interest categories">
                <div className="landing-art-grid"><div className="art-tile art-green"><span>01 / OUTSIDE</span><b>Take the<br />long way.</b><i>↗</i></div><div className="art-tile art-violet"><span>02 / MAKE</span><b>Try something<br />new.</b><i>✳</i></div><div className="art-tile art-photo"><span>03 / TOGETHER</span><b>Show up<br />as you are.</b><i>＋</i></div><div className="art-tile art-orange"><span>04 / LOCAL</span><b>Find your<br />usual.</b><i>◌</i></div></div>
                <div className="art-sticker">NEAR<br />& DEAR</div>
                <div className="art-caption"><span>YOUR NEXT GOOD THING</span><b>is closer than you think.</b></div>
              </div>
            </section>
            <section className="landing-interest-strip"><span>WHAT ARE YOU INTO?</span>{["Coffee walks", "Live music", "Creative hours", "Weekend outdoors", "Meet your neighbours"].map((interest) => <button key={interest} onClick={() => openPublicPage("discover")}>{interest}<ChevronRight size={14} /></button>)}</section>
            <section className="landing-how" id="how-it-works"><div><span className="public-kicker">GOOD PLANS, LESS SCROLLING</span><h2>Make local life<br /><em>feel closer.</em></h2></div><div className="landing-how-steps"><article><b>01</b><div><h3>Find your thing</h3><p>Search real public events, nearby places, and plans from people around you.</p></div></article><article><b>02</b><div><h3>Bring a neighbour</h3><p>Save a place, send a friend request, or start a small plan around an interest.</p></div></article><article><b>03</b><div><h3>Make it a regular</h3><p>Keep conversations and local plans together in one neighbourhood space.</p></div></article></div></section>
            <section className="landing-host"><div><span className="public-kicker">FOR LOCAL HOSTS</span><h2>Have an idea?<br /><em>Give it a place.</em></h2></div><p>Invite neighbours to a walk, coffee, game night, or community activity. You choose the details and who can join.</p><button className="public-cta" onClick={() => openAuth("signup", true)}>Start hosting <ChevronRight size={18} /></button></section>
          </>
        )}
        <footer className="public-footer"><button className="public-brand" onClick={() => openPublicPage("discover")}><span className="public-brand-mark"><MapPin size={18} /></span>NearNest</button><span>Find events. Meet your people.</span><button onClick={() => openAuth("login")}>Member sign in</button></footer>
      </main>
    );
  }

  if (!session && showAuth) {
    return (
      <main className="organizer-auth-page">
        <header className="organizer-auth-nav"><button type="button" className="public-brand" onClick={() => openPublicPage("home")}><span className="public-brand-mark"><MapPin size={18} /></span>NearNest</button><button className="public-signin" onClick={() => openPublicPage("discover")}>Discover <ChevronRight size={15} /></button></header>
        <div className="organizer-auth-layout">
          <section className="organizer-art-panel">
            <span className="public-kicker">A LITTLE LOCAL. A LOT MORE LIFE.</span>
            <div className="organizer-collage"><div className="collage-cell collage-lilac"><b>Make<br />a plan.</b><span>01 / GATHER</span></div><div className="collage-cell collage-green"><b>Find<br />your crew.</b><span>02 / CONNECT</span></div><div className="collage-cell collage-orange"><b>Keep it<br />close.</b><span>03 / NEIGHBOURHOOD</span></div><div className="collage-cell collage-black"><MapPin size={38} /><span>NEARNEST LOCAL</span></div></div>
            <p>Good things happen when people make the first move.</p>
          </section>
          <form className="auth-card organizer-auth-card" onSubmit={submitAuth}>
            <span className="public-kicker">{organizerIntent ? "FOR COMMUNITY ORGANIZERS" : "YOUR PEOPLE ARE NEARER"}</span>
          <h1>{authMode === "login" ? "Welcome back" : "Create your account"}</h1>
          <p className="auth-lead">
            {authMode === "login"
              ? "Sign in to explore local places and connect with neighbours."
              : organizerIntent ? "Create your host profile and start bringing your neighbourhood together." : "Join your local neighbourhood community."}
          </p>

          {authMode === "signup" && (
            <>
              <label className="auth-field">Full name<input type="text" autoComplete="name" value={authName} onChange={(e) => setAuthName(e.target.value)} placeholder="Your name" required /></label>
              <label className="auth-field">City<input type="text" autoComplete="address-level2" value={authCity} onChange={(e) => setAuthCity(e.target.value)} placeholder="e.g. Ahmedabad" required minLength={2} /></label>
              <label className="auth-field">What events do you like?<input type="text" value={authInterests} onChange={(e) => setAuthInterests(e.target.value)} placeholder="Music, food, fitness…" /></label>
            </>
          )}
          <label className="auth-field">
            Email
            <input
              type="email"
              autoComplete="email"
              value={authEmail}
              onChange={(e) => setAuthEmail(e.target.value)}
              placeholder="you@example.com"
              required
            />
          </label>
          <label className="auth-field">
            Password
            <input
              type="password"
              autoComplete={authMode === "login" ? "current-password" : "new-password"}
              value={authPassword}
              onChange={(e) => setAuthPassword(e.target.value)}
              minLength={6}
              placeholder="At least 6 characters"
              required
            />
          </label>

          {authError && (
            <div className="alert-banner" role="alert">
              <AlertCircle size={18} aria-hidden="true" />
              <span>{authError}</span>
            </div>
          )}

          <button type="submit" disabled={authBusy} className="primary-button auth-submit">
            {authBusy ? "Please wait…" : authMode === "login" ? "Sign in" : "Create account"}
          </button>

          <p className="auth-switch">
            {authMode === "login" ? "New to NearNest?" : "Already have an account?"}{" "}
            <button
              type="button"
              className="link-button"
              onClick={() => openAuth(authMode === "login" ? "signup" : "login", organizerIntent)}
            >
              {authMode === "login" ? "Create account" : "Sign in"}
            </button>
          </p>
          <p className="auth-privacy">
            {authMode === "login" ? "Your account is private. Your city helps us personalize event discovery." : "Create an account to save events, RSVP, and connect with people going."}
          </p>
            <button type="button" className="auth-back" onClick={() => openPublicPage("home")}><ArrowLeft size={15} /> Back to NearNest</button>
        </form>
        </div>
      </main>
    );
  }

  function PlaceCard({ place }) {
    const isSaved = savedIds.has(place.id);
    const mapUrl = buildOsmMapUrl(place.lat, place.lon);
    const distanceLabel =
      typeof place.distanceKm === "number" ? formatDistance(place.distanceKm) : "Saved place";

    return (
      <article className="place-card">
        <div className="place-art" style={{ background: place.color || "#ECEAF7" }}>
          <span className="place-emoji" aria-hidden="true">
            {place.icon || "📍"}
          </span>
          <button
            type="button"
            className={`heart-button ${isSaved ? "liked" : ""}`}
            aria-label={isSaved ? `Remove ${place.name} from saved places` : `Save ${place.name}`}
            aria-pressed={isSaved}
            onClick={() => toggleFavorite(place)}
          >
            <Heart size={18} fill={isSaved ? "currentColor" : "none"} />
          </button>
          <span className="nearby-badge">
            <Navigation size={11} aria-hidden="true" /> {place.rawType || "Place"}
          </span>
        </div>

        <div className="place-details">
          <h3>{place.name}</h3>
          <p className="place-category">{place.rawType}</p>
          <div className="place-footer">
            <span className="place-distance">
              <MapPin size={14} aria-hidden="true" /> {distanceLabel}
            </span>
          </div>
          {mapUrl && (
            <div className="place-actions-row">
              <a
                className="mini-action-btn"
                href={mapUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Open ${place.name} on OpenStreetMap`}
              >
                <ExternalLink size={13} aria-hidden="true" /> Map
              </a>
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => shareOrCopyPlace(place)}
                aria-label={`Share meet-up link for ${place.name}`}
              >
                {navigator.share ? (
                  <Share2 size={13} aria-hidden="true" />
                ) : (
                  <Copy size={13} aria-hidden="true" />
                )}{" "}
                Meet up
              </button>
            </div>
          )}
        </div>
      </article>
    );
  }

  // eslint-disable-next-line no-unused-vars
  function renderHome() {
    const starterAreas = [profile?.city, "Toronto", "London", "Mumbai"]
      .filter(Boolean)
      .filter((item, idx, arr) => arr.findIndex((x) => x.toLowerCase() === item.toLowerCase()) === idx)
      .slice(0, 3);

    return (
      <>
        <section className="welcome-row">
          <div>
            <div className="eyebrow">Your local community</div>
            <h1>
              {profile?.name ? `Welcome back, ${profile.name.split(" ")[0]}` : "Find your kind of place."}
            </h1>
            <p className="subtitle">
              Discover nearby spots, connect with neighbours, and message friends securely.
            </p>
          </div>
          <button type="button" className="primary-button" onClick={() => navigate("Explore")}>
            <Compass size={17} aria-hidden="true" /> Explore places
          </button>
        </section>

        {profile && !profile.completed_onboarding && (
          <div className="alert-banner info" style={{ marginTop: 18 }}>
            <UserRound size={18} aria-hidden="true" />
            <div style={{ flex: 1 }}>
              <strong>Finish setting up your profile</strong>
              <div>Add your city, bio, and interests so neighbours can recognise you.</div>
            </div>
            <button
              type="button"
              className="secondary-button"
              style={{ minHeight: 36, padding: "6px 12px" }}
              onClick={() => navigate("Profile")}
            >
              Complete profile
            </button>
          </div>
        )}

        <section className="hero" aria-label="Discover NearNest">
          <div className="hero-content">
            <span className="hero-tag">
              <MapPin size={14} aria-hidden="true" />{" "}
              {profile?.neighbourhood || profile?.city || "Your neighbourhood"}
            </span>
            <h2>
              Good places.
              <br />
              Trusted connections.
            </h2>
            <p>
              Search any neighbourhood or use your device location on demand to discover real OpenStreetMap spots nearby.
            </p>
            <button type="button" className="hero-button" onClick={() => navigate("Explore")}>
              Start exploring <ChevronRight size={17} aria-hidden="true" />
            </button>
          </div>
          <div className="hero-illustration" aria-hidden="true">
            <div className="illustration-circle circle-one" />
            <div className="illustration-circle circle-two" />
            <div className="map-pin-large">
              <MapPin size={48} />
            </div>
          </div>
        </section>

        <div className="section-heading">
          <div>
            <div className="eyebrow">Nearby discovery</div>
            <h2>{places.length ? "Places from your search" : "Explore a neighbourhood"}</h2>
          </div>
          <button type="button" className="text-button" onClick={() => navigate("Explore")}>
            Open Explore <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>

        {places.length ? (
          <section className="places-grid">
            {places.slice(0, 6).map((place) => (
              <PlaceCard key={place.id} place={place} />
            ))}
          </section>
        ) : (
          <div className="empty-card">
            <Compass size={32} color="#514b83" aria-hidden="true" />
            <h3>No location searched yet</h3>
            <p>
              We never guess your location automatically. Open Explore to search a city or use your current location.
            </p>
            <div className="chip-row" style={{ margin: "4px 0 0", justifyContent: "center" }}>
              {starterAreas.map((area) => (
                <button
                  key={area}
                  type="button"
                  className="filter-chip"
                  onClick={() => {
                    setPlaceQuery(area);
                    navigate("Explore");
                    runPlaceSearch({ queryText: area });
                  }}
                >
                  Explore {area}
                </button>
              ))}
            </div>
          </div>
        )}

        {savedPlaces.length > 0 && (
          <>
            <div className="section-heading">
              <div>
                <div className="eyebrow">Saved</div>
                <h2>Your saved places</h2>
              </div>
              <button type="button" className="text-button" onClick={() => navigate("Profile")}>
                Manage in Profile <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
            <section className="places-grid">
              {savedPlaces.slice(0, 3).map((place) => (
                <PlaceCard key={place.id} place={place} />
              ))}
            </section>
          </>
        )}

        <section className="community-banner">
          <div className="community-icon" aria-hidden="true">
            <Users size={22} />
          </div>
          <div>
            <h3>
              {incomingRequests.length
                ? `${incomingRequests.length} pending friend request${incomingRequests.length === 1 ? "" : "s"}`
                : "Your neighbourhood circle"}
            </h3>
            <p>
              {friends.length
                ? `Connected with ${friends.length} friend${friends.length === 1 ? "" : "s"}.`
                : "Find registered NearNest members and send a friend request."}
            </p>
          </div>
          <button type="button" className="primary-button" onClick={() => navigate("Friends")}>
            {incomingRequests.length ? "Review requests" : "Meet neighbours"}{" "}
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </section>
      </>
    );
  }

  function renderHosts() {
    const hostTerm = peopleQuery.trim().toLowerCase();
    const hosts = communityPeople.filter((person) => person.id !== userId && (!hostTerm || `${person.name || ""} ${person.username || ""} ${person.city || ""} ${(person.interests || []).join(" ")}`.toLowerCase().includes(hostTerm)));
    return (
      <section className="hosts-page">
        <div className="eyebrow">Meet the people behind the plans</div>
        <h1>Discover hosts</h1>
        <p className="subtitle">Find local organizers, follow their events, and connect around the things you love.</p>
        <div className="events-tools">
          <div className="events-search"><Search size={18}/><input value={peopleQuery} onChange={(e) => setPeopleQuery(e.target.value)} placeholder="Search hosts, interests, or city" aria-label="Search hosts" /></div>
          <button type="button" className="secondary-button" onClick={() => navigate("Friends")}>Your friends</button>
        </div>
        <div className="people-list">
          {hosts.length ? hosts.map((person) => (
            <article className="person-card" key={person.id}>
              <div className="person-avatar">{person.avatar_url ? <img src={person.avatar_url} alt="" onError={(e) => { e.currentTarget.remove(); e.currentTarget.parentElement.textContent = (person.name || person.username || "H").slice(0,1).toUpperCase(); }} /> : (person.name || person.username || "H").slice(0,1).toUpperCase()}</div>
              <div className="person-info"><h3>{person.name || person.username || "NearNest host"}</h3><p>{[person.city, person.interests?.slice?.(0, 2).join(" · ")].filter(Boolean).join(" · ") || "Event host"}</p>{person.bio && <p className="person-bio">{person.bio}</p>}</div>
              <div className="person-actions">{friendIds.has(person.id) ? <button type="button" className="secondary-button" onClick={() => { setSelectedChat(person); navigate("Messages"); }}><MessageCircle size={15}/> Message</button> : outgoingSet.has(person.id) ? <span className="status-pill">Request sent</span> : <button type="button" className="primary-button" disabled={actionBusyId === person.id} onClick={() => sendFriendRequest(person)}><UserPlus size={15}/> Connect</button>}</div>
            </article>
          )) : <div className="empty-card"><Users size={28}/><h3>Hosts are joining NearNest</h3><p>When organizers create profiles, you’ll find them here.</p></div>}
        </div>
      </section>
    );
  }

  // eslint-disable-next-line no-unused-vars
  function renderExplore() {
    return (
      <>
        <div className="eyebrow">Discover your neighbourhood</div>
        <h1>Explore places</h1>
        <p className="subtitle">
          Search a city or landmark manually, or explicitly share your current device location for this search only.
        </p>

        <form className="search-panel" onSubmit={handlePlaceQuerySubmit}>
          <Search size={19} aria-hidden="true" />
          <input
            value={placeQuery}
            onChange={(e) => setPlaceQuery(e.target.value)}
            placeholder="Search a city, neighbourhood, or landmark…"
            aria-label="Search city, neighbourhood, or landmark"
          />
          <button type="submit" disabled={placeBusy}>
            {placeBusy ? "Searching…" : "Search"}
          </button>
        </form>

        <div className="location-actions">
          <button
            type="button"
            className="primary-button"
            onClick={handleUseCurrentLocation}
            disabled={placeBusy}
          >
            <Navigation size={16} aria-hidden="true" />
            {placeBusy ? "Finding places…" : "Use current location"}
          </button>
          <p className="location-status" role="status" aria-live="polite">
            {placeStatus}
          </p>
        </div>

        {placeError && (
          <div className="alert-banner" role="alert">
            <AlertCircle size={18} aria-hidden="true" />
            <span style={{ flex: 1 }}>{placeError}</span>
            {lastSearchContext && (
              <button
                type="button"
                className="secondary-button"
                style={{ minHeight: 34, padding: "4px 10px" }}
                onClick={() => runPlaceSearch(lastSearchContext)}
              >
                <RefreshCw size={14} aria-hidden="true" /> Retry
              </button>
            )}
          </div>
        )}

        {places.length > 0 && (
          <>
            <div className="search-panel" style={{ marginTop: 10 }}>
              <Search size={17} aria-hidden="true" />
              <input
                value={placeFilter}
                onChange={(e) => setPlaceFilter(e.target.value)}
                placeholder="Filter loaded places by name or type…"
                aria-label="Filter loaded places"
              />
            </div>

            <div className="chip-row" role="group" aria-label="Filter by place category">
              {PLACE_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className={`filter-chip ${placeCategory === cat.id ? "active" : ""}`}
                  aria-pressed={placeCategory === cat.id}
                  onClick={() => setPlaceCategory(cat.id)}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </>
        )}

        {filteredPlaces.length > 0 ? (
          <section className="places-grid">
            {filteredPlaces.map((place) => (
              <PlaceCard key={place.id} place={place} />
            ))}
          </section>
        ) : (
          <div className="empty-card">
            <MapPin size={30} color="#514b83" aria-hidden="true" />
            <h3>
              {placeBusy
                ? "Searching nearby…"
                : places.length
                ? "No places match these filters"
                : "Search a location to discover places"}
            </h3>
            <p>
              {places.length
                ? "Clear your category or keyword filter to see all loaded places."
                : "Your coordinates are used only to look up public OpenStreetMap spots and are not saved to your profile."}
            </p>
            {places.length > 0 && (
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  setPlaceCategory("all");
                  setPlaceFilter("");
                }}
              >
                Reset filters
              </button>
            )}
          </div>
        )}

        {(places.length > 0 || placeCoords) && (
          <p className="osm-attribution">
            Distances are approximate.{" "}
            <a href={OSM_COPYRIGHT_URL} target="_blank" rel="noopener noreferrer">
              {OSM_ATTRIBUTION}
            </a>
            . Search coordinates are not saved to your profile.
          </p>
        )}

        <div className="section-heading">
          <div>
            <div className="eyebrow">Your community</div>
            <h2>People sharing their neighbourhood</h2>
          </div>
          <button type="button" className="text-button" onClick={() => navigate("Friends")}>
            View all members <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="people-list">
          {neighbourhoodPeers.length > 0 ? (
            neighbourhoodPeers.map((person) => (
              <article className="person-card" key={person.id}>
                <div className="person-avatar">
                  {person.avatar_url ? (
                    <img src={person.avatar_url} alt={person.name || "Member"} />
                  ) : (
                    (person.name || person.username || "N").slice(0, 1).toUpperCase()
                  )}
                </div>
                <div className="person-info">
                  <h3>{person.name || person.username || "NearNest member"}</h3>
                  <p>
                    {person.neighbourhood ? `${person.neighbourhood} · ` : ""}
                    {person.city}
                  </p>
                  {person.bio && <p className="person-bio">{person.bio}</p>}
                </div>
                <div className="person-actions">
                  {friendIds.has(person.id) ? (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => {
                        setSelectedChat(person);
                        navigate("Messages");
                      }}
                    >
                      <MessageCircle size={15} aria-hidden="true" /> Message
                    </button>
                  ) : outgoingSet.has(person.id) ? (
                    <span className="status-pill">Request sent</span>
                  ) : (
                    <button
                      type="button"
                      className="primary-button"
                      disabled={actionBusyId === person.id}
                      onClick={() => sendFriendRequest(person)}
                    >
                      <UserPlus size={15} aria-hidden="true" /> Connect
                    </button>
                  )}
                </div>
              </article>
            ))
          ) : (
            <p className="subtitle">
              {profile?.city
                ? `No other members in ${profile.city} have opted into neighbourhood sharing yet.`
                : "Add your city in Profile to see neighbours in your area."}
            </p>
          )}
        </div>
      </>
    );
  }

  function renderFriends() {
    return (
      <>
        <div className="welcome-row">
          <div>
            <div className="eyebrow">Your community</div>
            <h1>Friends &amp; Neighbours</h1>
            <p className="subtitle">
              Connect with registered NearNest members and manage incoming friend requests.
            </p>
          </div>
          <button
            type="button"
            className="secondary-button"
            onClick={loadCommunity}
            disabled={communityBusy}
          >
            <RefreshCw size={15} aria-hidden="true" /> {communityBusy ? "Refreshing…" : "Refresh"}
          </button>
        </div>

        {communityError && (
          <div className="alert-banner" role="alert" style={{ marginTop: 16 }}>
            <AlertCircle size={18} aria-hidden="true" />
            <span style={{ flex: 1 }}>{communityError}</span>
            <button
              type="button"
              className="secondary-button"
              style={{ minHeight: 34, padding: "4px 10px" }}
              onClick={loadCommunity}
            >
              Retry
            </button>
          </div>
        )}

        {incomingRequests.length > 0 && (
          <>
            <div className="section-heading">
              <div>
                <div className="eyebrow">Pending</div>
                <h2>Incoming requests ({incomingRequests.length})</h2>
              </div>
            </div>
            <div className="people-list">
              {incomingRequests.map((req) => (
                <article className="person-card unread" key={req.id}>
                  <div className="person-avatar">
                    {(req.sender?.name || req.sender?.username || "N").slice(0, 1).toUpperCase()}
                  </div>
                  <div className="person-info">
                    <h3>{req.sender?.name || req.sender?.username || "NearNest member"}</h3>
                    <p>
                      {req.sender?.username ? `@${req.sender.username}` : "Wants to connect"}
                      {req.sender?.city ? ` · ${req.sender.city}` : ""}
                    </p>
                  </div>
                  <div className="person-actions">
                    <button
                      type="button"
                      className="primary-button"
                      disabled={actionBusyId === req.id}
                      onClick={() => respondToRequest(req, true)}
                    >
                      <Check size={15} aria-hidden="true" /> Accept
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={actionBusyId === req.id}
                      onClick={() => respondToRequest(req, false)}
                    >
                      <X size={15} aria-hidden="true" /> Decline
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}

        <div className="section-heading">
          <div>
            <div className="eyebrow">Connections</div>
            <h2>Your friends ({friends.length})</h2>
          </div>
        </div>

        {friends.length > 0 ? (
          <div className="people-list">
            {friends.map((friend) => (
              <article className="person-card" key={friend.id}>
                <div className="person-avatar">
                  {friend.avatar_url ? (
                    <img src={friend.avatar_url} alt={friend.name || "Friend"} />
                  ) : (
                    (friend.name || friend.username || "F").slice(0, 1).toUpperCase()
                  )}
                </div>
                <div className="person-info">
                  <h3>{friend.name || friend.username || "NearNest member"}</h3>
                  <p>
                    {friend.username ? `@${friend.username}` : ""}
                    {friend.city ? ` · ${friend.city}` : ""}
                    {friend.hasSharedLocation ? " · Sharing location with friends" : ""}
                  </p>
                  {friend.bio && <p className="person-bio">{friend.bio}</p>}
                </div>
                <div className="person-actions">
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => {
                      setSelectedChat(friend);
                      navigate("Messages");
                    }}
                  >
                    <MessageCircle size={15} aria-hidden="true" /> Message
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="empty-card">
            <Users size={30} color="#514b83" aria-hidden="true" />
            <h3>No connections yet</h3>
            <p>Send a friend request to a member below or ask a neighbour to join NearNest.</p>
          </div>
        )}

        <div className="section-heading">
          <div>
            <div className="eyebrow">Directory</div>
            <h2>Discover people</h2>
          </div>
        </div>

        <div className="search-panel">
          <Search size={19} aria-hidden="true" />
          <input
            value={peopleQuery}
            onChange={(e) => setPeopleQuery(e.target.value)}
            placeholder="Search by name, username, city, or interest…"
            aria-label="Search people"
          />
        </div>

        <div className="people-list">
          {filteredPeople.map((person) => {
            const incoming = incomingSenderIds.get(person.id);
            const isOutgoing = outgoingSet.has(person.id);
            const interests = Array.isArray(person.interests) ? person.interests : [];
            return (
              <article className="person-card" key={person.id}>
                <div className="person-avatar">
                  {person.avatar_url ? (
                    <img src={person.avatar_url} alt={person.name || "Member"} />
                  ) : (
                    (person.name || person.username || "N").slice(0, 1).toUpperCase()
                  )}
                </div>
                <div className="person-info">
                  <h3>{person.name || person.username || "NearNest member"}</h3>
                  <p>
                    {person.username ? `@${person.username}` : "Username not set"}
                    {person.city ? ` · ${person.city}` : ""}
                    {person.neighbourhood ? ` (${person.neighbourhood})` : ""}
                  </p>
                  {person.bio && <p className="person-bio">{person.bio}</p>}
                  {interests.length > 0 && <p>Interests: {interests.slice(0, 4).join(", ")}</p>}
                </div>
                <div className="person-actions">
                  {incoming ? (
                    <button
                      type="button"
                      className="primary-button"
                      disabled={actionBusyId === incoming.id}
                      onClick={() => respondToRequest(incoming, true)}
                    >
                      <UserCheck size={15} aria-hidden="true" /> Accept
                    </button>
                  ) : isOutgoing ? (
                    <span className="status-pill">Request sent</span>
                  ) : (
                    <button
                      type="button"
                      className="primary-button"
                      disabled={actionBusyId === person.id}
                      onClick={() => sendFriendRequest(person)}
                    >
                      <UserPlus size={15} aria-hidden="true" /> Add friend
                    </button>
                  )}
                </div>
              </article>
            );
          })}
          {!filteredPeople.length && !communityBusy && (
            <div className="empty-card">
              <h3>{communityPeople.length ? "No matching members" : "No other members found yet"}</h3>
              <p>
                {communityPeople.length
                  ? "Try clearing your search filter."
                  : "Invite a neighbour or test with a second NearNest account."}
              </p>
            </div>
          )}
        </div>
      </>
    );
  }

  function renderMessages() {
    if (selectedChat) {
      return (
        <>
          <button
            type="button"
            className="text-button"
            onClick={() => setSelectedChat(null)}
            style={{ marginBottom: 8 }}
          >
            <ArrowLeft size={16} aria-hidden="true" /> Back to messages
          </button>
          <h1>{selectedChat.name || selectedChat.username || "Chat"}</h1>
          <p className="subtitle">
            Private conversation{selectedChat.city ? ` · ${selectedChat.city}` : ""}
          </p>

          {chatError && (
            <div className="alert-banner" role="alert" style={{ marginTop: 12 }}>
              <AlertCircle size={18} aria-hidden="true" />
              <span>{chatError}</span>
            </div>
          )}

          <div className="chat-box">
            <div className="chat-messages">
              {chatBusy && !chatMessages.length ? (
                <p className="subtitle">Loading conversation…</p>
              ) : chatMessages.length ? (
                chatMessages.map((msg) => {
                  const mine = msg.sender_id === userId;
                  return (
                    <div className={`chat-bubble ${mine ? "mine" : ""}`} key={msg.id}>
                      <div>{msg.content}</div>
                      <span className="chat-time">
                        {new Date(msg.created_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                  );
                })
              ) : (
                <p className="subtitle">No messages yet. Say hello to start the conversation.</p>
              )}
            </div>

            <form className="chat-input" onSubmit={sendMessage}>
              <input
                value={messageInput}
                onChange={(e) => setMessageInput(e.target.value)}
                placeholder="Write a message…"
                aria-label="Message text"
                maxLength={4000}
              />
              <button
                className="primary-button"
                type="submit"
                disabled={sendingMessage || !messageInput.trim()}
                aria-label="Send message"
              >
                <Send size={17} aria-hidden="true" /> Send
              </button>
            </form>
          </div>
        </>
      );
    }

    return (
      <>
        <div className="eyebrow">Stay connected</div>
        <h1>Messages</h1>
        <p className="subtitle">Direct messages with your accepted NearNest friends.</p>

        {friends.length > 0 ? (
          <div className="people-list">
            {friends.map((friend) => (
              <button
                type="button"
                className="person-card message-person"
                key={friend.id}
                onClick={() => setSelectedChat(friend)}
              >
                <div className="person-avatar">
                  {friend.avatar_url ? (
                    <img src={friend.avatar_url} alt={friend.name || "Friend"} />
                  ) : (
                    (friend.name || friend.username || "F").slice(0, 1).toUpperCase()
                  )}
                </div>
                <div className="person-info">
                  <h3>{friend.name || friend.username || "NearNest member"}</h3>
                  <p>Tap to open conversation</p>
                </div>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            ))}
          </div>
        ) : (
          <div className="empty-card" style={{ marginTop: 18 }}>
            <MessageCircle size={32} color="#514b83" aria-hidden="true" />
            <h3>No conversations yet</h3>
            <p>Messaging is enabled once you and another neighbour accept a friend request.</p>
            <button type="button" className="primary-button" onClick={() => navigate("Friends")}>
              Find neighbours
            </button>
          </div>
        )}
      </>
    );
  }

  function renderNotifications() {
    return (
      <>
        <div className="welcome-row">
          <div>
            <div className="eyebrow">Updates</div>
            <h1>Notifications</h1>
            <p className="subtitle">Friend requests, acceptances, and new messages.</p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {unreadNotifCount > 0 && (
              <button type="button" className="secondary-button" onClick={markAllNotificationsRead}>
                Mark all read
              </button>
            )}
            <button
              type="button"
              className="secondary-button"
              onClick={loadNotifications}
              disabled={notifBusy}
            >
              <RefreshCw size={15} aria-hidden="true" /> Refresh
            </button>
          </div>
        </div>

        {notifError && (
          <div className="alert-banner" role="alert" style={{ marginTop: 16 }}>
            <AlertCircle size={18} aria-hidden="true" />
            <span>{notifError}</span>
          </div>
        )}

        {notifications.length > 0 ? (
          <div className="people-list">
            {notifications.map((n) => (
              <button
                type="button"
                key={n.id}
                className={`person-card message-person ${!n.read_at ? "unread" : ""}`}
                onClick={() => openNotification(n)}
              >
                <div className="person-avatar">
                  <Bell size={18} aria-hidden="true" />
                </div>
                <div className="person-info">
                  <h3>{n.title}</h3>
                  <p>{n.body}</p>
                  <p style={{ marginTop: 4, fontSize: 12 }}>
                    {new Date(n.created_at).toLocaleString()}
                  </p>
                </div>
                {!n.read_at && <span className="status-pill">New</span>}
              </button>
            ))}
          </div>
        ) : (
          <div className="empty-card" style={{ marginTop: 18 }}>
            <Bell size={32} color="#514b83" aria-hidden="true" />
            <h3>You&apos;re all caught up</h3>
            <p>Friend requests and incoming message notifications will appear here.</p>
          </div>
        )}
      </>
    );
  }

  function renderProfile() {
    const completionItems = [
      profile?.name,
      profile?.username,
      profile?.bio,
      profile?.city,
      profile?.neighbourhood,
      (profile?.interests || []).length,
      profile?.avatar_url,
    ];
    const completionPct = Math.round(
      (completionItems.filter(Boolean).length / completionItems.length) * 100
    );

    return (
      <>
        <div className="eyebrow">Your space</div>
        <h1>My profile</h1>

        <section className="profile-card">
          <div className="profile-photo-wrap">
              {profile?.avatar_url ? (
                <img className="profile-avatar profile-photo" src={profile.avatar_url} alt="Your profile" onError={() => setProfile((old) => old ? { ...old, avatar_url: null } : old)} />
            ) : (
              <div className="profile-avatar">
                {(profile?.name || session.user.email || "N").slice(0, 1).toUpperCase()}
              </div>
            )}
            <label className="photo-upload-button">
              {photoBusy ? "Uploading…" : "Change photo"}
              <input type="file" accept="image/*" onChange={uploadProfilePhoto} disabled={photoBusy} />
            </label>
          </div>
          <h2>{profile?.name || "Your NearNest profile"}</h2>
          <p className="subtitle">{session.user.email}</p>

          <div className="profile-completion">
            <div className="completion-copy">
              <strong>Profile completion</strong>
              <span>{completionPct}%</span>
            </div>
            <div className="completion-track" role="progressbar" aria-valuenow={completionPct} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ width: `${completionPct}%` }} />
            </div>
          </div>

          <div className="profile-stats">
            <div>
              <strong>{friends.length}</strong>
              <span>Connections</span>
            </div>
            <div>
              <strong>{savedPlaces.length}</strong>
              <span>Saved places</span>
            </div>
            <div>
              <strong>{incomingRequests.length}</strong>
              <span>Pending requests</span>
            </div>
          </div>
        </section>

        <div className="section-heading">
          <div>
            <div className="eyebrow">Profile details</div>
            <h2>Edit your details</h2>
          </div>
        </div>

        <form
          key={`${profile?.id || "p"}-${profile?.updated_at || "0"}`}
          onSubmit={saveProfile}
          className="profile-edit-form"
        >
          <label className="profile-field">
            Full name
            <input
              name="profileName"
              defaultValue={profile?.name || ""}
              required
              maxLength={80}
            />
          </label>
          <label className="profile-field">
            Username
            <input
              name="username"
              defaultValue={profile?.username || ""}
              maxLength={40}
              placeholder="e.g. aarav_p"
            />
          </label>
          <label className="profile-field">
            About you
            <textarea
              name="bio"
              defaultValue={profile?.bio || ""}
              maxLength={300}
              rows={3}
              placeholder="A little about your interests or neighbourhood…"
            />
          </label>
          <label className="profile-field">
            City
            <input name="city" defaultValue={profile?.city || ""} maxLength={80} />
          </label>
          <label className="profile-field">
            Interests (comma-separated)
            <input
              name="interests"
              defaultValue={(profile?.interests || []).join(", ")}
              maxLength={300}
              placeholder="Coffee, walking, photography, books"
            />
          </label>
          <p className="profile-form-hint">Your city helps you find local events and organizers. NearNest does not use device location for discovery.</p>
          <button
            className="primary-button profile-save-button"
            type="submit"
            disabled={profileBusy}
          >
            {profileBusy ? "Saving…" : "Save profile"}
          </button>
        </form>

        <div className="section-heading">
          <div>
            <div className="eyebrow">Your activity</div>
            <h2>Your event community</h2>
          </div>
        </div>

        {savedPlaces.length > 0 ? (
          <section className="places-grid">
            {savedPlaces.map((place) => (
              <PlaceCard key={place.id} place={place} />
            ))}
          </section>
        ) : (
          <p className="subtitle">Your event RSVPs, host updates, and conversations with event friends are all in one place.</p>
        )}

        <button type="button" className="settings-row" onClick={signOut}>
          <LogOut size={18} aria-hidden="true" /> Sign out{" "}
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </>
    );
  }

  function renderContent() {
    switch (active) {
      case "Hosts":
        return renderHosts();
      case "Activities":
        return <EventsPage session={session} profile={profile} />;
      case "Friends":
        return renderFriends();
      case "Messages":
        return renderMessages();
      case "Notifications":
        return renderNotifications();
      case "Profile":
        return renderProfile();
      case "Discover":
      default:
        return <PublicDiscoverPage profile={profile} />;
    }
  }

  return (
    <div className="app-shell">
      {menuOpen && (
        <div
          className="sidebar-backdrop open"
          onClick={() => setMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`} aria-label="Primary navigation">
        <div className="brand">
          <div className="brand-icon" aria-hidden="true">
            <CalendarDays size={22} />
          </div>
          <span>
            Near<span className="brand-light">Nest</span>
          </span>
        </div>

        <div className="sidebar-label">Menu</div>
        <nav className="side-nav">
          {NAVIGATION.map(({ name, icon: Icon }) => (
            <button
              type="button"
              key={name}
              className={`nav-item ${active === name ? "active" : ""}`}
              aria-current={active === name ? "page" : undefined}
              onClick={() => navigate(name)}
            >
              <Icon size={19} aria-hidden="true" />
              <span>{name}</span>
              {name === "Friends" && incomingRequests.length > 0 && (
                <span className="nav-badge">{incomingRequests.length}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="location-mini">
            <MapPin size={18} aria-hidden="true" />
            <div>
              <strong>{profile?.city || "Your city"}</strong>
              <span>Events & local hosts</span>
            </div>
          </div>
          <p>Find your people. Find your next event.</p>
        </div>
      </aside>

      <div className="main-content">
        <header className="topbar">
          <button
            type="button"
            className="mobile-menu icon-button"
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X size={21} /> : <Menu size={21} />}
          </button>
          <div className="breadcrumb">
            NearNest <span>/</span> {active}
          </div>
          <div className="topbar-actions">
            <button
              type="button"
              className="icon-button"
              aria-label={
                unreadNotifCount
                  ? `Notifications (${unreadNotifCount} unread)`
                  : "Notifications"
              }
              onClick={() => navigate("Notifications")}
            >
              <Bell size={20} />
              {unreadNotifCount > 0 && <span className="unread-dot" aria-hidden="true" />}
            </button>
            <button
              type="button"
              className="avatar"
              aria-label="Open profile"
              onClick={() => navigate("Profile")}
            >
              {profile?.avatar_url ? (
                <img src={profile.avatar_url} alt="" onError={() => setProfile((old) => old ? { ...old, avatar_url: null } : old)} />
              ) : (
                (profile?.name || session.user.email || "N").slice(0, 1).toUpperCase()
              )}
            </button>
          </div>
        </header>

        <main className="page-content">
          {renderContent()}
          <footer>© 2026 NearNest · Find your people. Find your place.</footer>
        </main>
      </div>

      <nav className="mobile-nav" aria-label="Bottom navigation">
        {NAVIGATION.map(({ name, icon: Icon }) => (
          <button
            type="button"
            key={name}
            className={active === name ? "mobile-active" : ""}
            aria-current={active === name ? "page" : undefined}
            onClick={() => navigate(name)}
          >
            <Icon size={20} aria-hidden="true" />
            <span>{name}</span>
          </button>
        ))}
      </nav>

      {notice && (
        <div className="toast" role="status" aria-live="polite">
          {notice.text}
        </div>
      )}
    </div>
  );
}
