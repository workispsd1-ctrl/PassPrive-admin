"use client";

import {
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { useParams, useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, X, ChevronDown, ChevronUp, Eye } from "lucide-react";
import { useSelector } from "react-redux";

import { RootState } from "@/store/store";
import { supabaseBrowser } from "@/lib/supabaseBrowser";
import { getTokenClient } from "@/lib/getTokenClient";
import { showToast } from "@/hooks/useToast";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import ServiceSwitches from "@/components/ServiceSwitches";
import OffersEditor from "@/components/OffersEditor";
import NfcTagCard from "@/components/NfcTagCard";
import BusinessRegistrationFields from "@/components/BusinessRegistrationFields";
import RestaurantAccessPanel from "./RestaurantAccessPanel";
import {
  emptyAuthorisedContact,
  fetchAuthorisedContact,
  saveAuthorisedContact,
} from "@/lib/merchantContacts";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  RestaurantFlatRecord,
  RestaurantSubscriptionInput,
  MERCHANT_PLAN_OPTIONS,
  BOOKING_SERVICE_TYPE_OPTIONS,
  togglesToServiceLevel,
  type MerchantPlan,
  type ServiceLevel,
  type BookingServiceType,
  buildRestaurantBasePayload,
  deleteRestaurantImages,
  fetchRestaurantDetail,
  fetchRestaurantDetailMerged,
  replaceRestaurantRelations,
  validateRestaurantOffers,
  uploadRestaurantImages,
  updateRestaurantBothDBs,
  buildTagRows,
  buildMediaRows,
  buildOfferRows,
  buildSubscriptionRows,
  buildOpeningHoursRows,
  fetchRestaurantDeals,
  replaceRestaurantDeals,
  validateRestaurantDeals,
  type RestaurantDealInput,
} from "@/lib/restaurantAdmin";
import DealsSection from "./DealsSection";
import { XlentPosPanel } from "../_components/XlentPos";
import MipsCredentialsPanel from "@/components/MipsCredentialsPanel";
import MerchantBoostsPanel from "@/app/dashboard/cashback-boosts/MerchantBoostsPanel";
import MenuOcrEditor from "./MenuOcrEditor";


const inputClass = "border border-gray-300 focus:border-gray-400 focus:ring-0 bg-white";
const HOUR_OPTIONS = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, "0")}:00`);
const API_BASE =
  process.env.NEXT_PUBLIC_BACKEND_URL?.replace(/\/$/, "") ||
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") ||
  "http://localhost:8000";

const FACILITY_OPTIONS = [
  "Air Conditioning",
  "WiFi",
  "Parking",
  "Valet Parking",
  "Outdoor Seating",
  "Live Music",
  "Family Friendly",
  "Wheelchair Accessible",
  "Pet Friendly",
  "Bar Available",
];

type MoodCategoryRecord = { title?: string };

function extractCategoryList(payload: unknown): MoodCategoryRecord[] {
  if (Array.isArray(payload)) return payload as MoodCategoryRecord[];
  const recordPayload =
    payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
  if (!recordPayload) return [];
  for (const key of ["data", "items", "results", "categories", "moodCategories"]) {
    if (Array.isArray(recordPayload[key])) return recordPayload[key] as MoodCategoryRecord[];
  }
  return [];
}

function commaSeparatedToArray(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function bookingTermsToTextarea(value: string[] | null | undefined) {
  return value?.join("\n") ?? "";
}

function bookingTermsToPayload(value: string) {
  const normalized = value
    .split(/\r?\n|,/)
    .map((item) => item.trim())
    .filter(Boolean);
  return normalized.length ? normalized : null;
}

function defaultSubscription(): RestaurantSubscriptionInput {
  return {
    plan_code: "",
    status: "active",
    unlock_all: false,
    time_slot_enabled: false,
    repeat_rewards_enabled: false,
    dish_discounts_enabled: false,
    starts_at: "",
    expires_at: "",
  };
}

function cloneRestaurant(record: RestaurantFlatRecord): RestaurantFlatRecord {
  return {
    ...record,
    cuisines: [...record.cuisines],
    facilities: [...record.facilities],
    highlights: [...record.highlights],
    worth_visit: [...record.worth_visit],
    mood_tags: [...record.mood_tags],
    food_images: [...record.food_images],
    ambience_images: [...record.ambience_images],
    menu: [...record.menu],
    offers: record.offers.map((offer) => ({ ...offer })),
    offer: record.offer ? { ...record.offer } : null,
    subscription: record.subscription ? { ...record.subscription } : null,
    reviews: [...record.reviews],
  };
}

export default function RestaurantDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { isAdmin } = useSelector((state: RootState) => state.admin);

  const [restaurant, setRestaurant] = useState<RestaurantFlatRecord | null>(null);
  const [restaurantOriginal, setRestaurantOriginal] = useState<RestaurantFlatRecord | null>(null);
  const [moodCategoryOptions, setMoodCategoryOptions] = useState<string[]>([]);
  const [deals, setDeals] = useState<RestaurantDealInput[]>([]);
  const [contact, setContact] = useState(emptyAuthorisedContact);
  const [contactOriginal, setContactOriginal] = useState(emptyAuthorisedContact);
  const [dealsOriginal, setDealsOriginal] = useState<RestaurantDealInput[]>([]);
  const [tierOptions, setTierOptions] = useState<string[]>([]);
  const [isSuperadmin, setIsSuperadmin] = useState(false);

  useEffect(() => {
    void (async () => {
      const { data: auth } = await supabaseBrowser.auth.getUser();
      if (!auth?.user) return;
      const { data } = await supabaseBrowser.from("users").select("role").eq("id", auth.user.id).maybeSingle();
      setIsSuperadmin(String(data?.role || "").toLowerCase().replace(/[\s_]+/g, "") === "superadmin");
    })();
  }, []);
  const [editMode, setEditMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [creatingCredentials, setCreatingCredentials] = useState(false);
  const [credentialEmail, setCredentialEmail] = useState("");
  const [credentialPassword, setCredentialPassword] = useState("");
  const [existingCredEmail, setExistingCredEmail] = useState<string | null>(null);

  const [foodImagesToAdd, setFoodImagesToAdd] = useState<File[]>([]);
  const [ambienceImagesToAdd, setAmbienceImagesToAdd] = useState<File[]>([]);
  const [menuImagesToAdd, setMenuImagesToAdd] = useState<File[]>([]);
  const [foodImagesToDelete, setFoodImagesToDelete] = useState<string[]>([]);
  const [ambienceImagesToDelete, setAmbienceImagesToDelete] = useState<string[]>([]);
  const [menuImagesToDelete, setMenuImagesToDelete] = useState<string[]>([]);
  const [foodImagesToReplace, setFoodImagesToReplace] = useState<Record<string, File>>({});
  const [ambienceImagesToReplace, setAmbienceImagesToReplace] = useState<Record<string, File>>({});
  const [menuImagesToReplace, setMenuImagesToReplace] = useState<Record<string, File>>({});

  useEffect(() => {
    const loadRestaurant = async () => {
      try {
        // Fetch from both DBs and show the merged result
        const data = await fetchRestaurantDetailMerged(id);
        setRestaurant(cloneRestaurant(data));
        setRestaurantOriginal(cloneRestaurant(data));
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : "Failed to load restaurant";
        showToast({
          type: "error",
          title: "Failed to load restaurant",
          description: message,
        });
      }
    };

    void loadRestaurant();
  }, [id]);

  useEffect(() => {
    const loadDeals = async () => {
      try {
        const rows = await fetchRestaurantDeals(id);
        setDeals(rows);
        setDealsOriginal(rows.map((deal) => ({ ...deal, tiers: deal.tiers.map((t) => ({ ...t })) })));
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : "Failed to load deals";
        showToast({ type: "error", title: "Failed to load deals", description: message });
      }
    };

    void loadDeals();
  }, [id]);

  useEffect(() => {
    fetchAuthorisedContact("restaurant", id)
      .then((row) => {
        setContact(row);
        setContactOriginal(row);
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "Failed to load authorised contact";
        showToast({ type: "error", title: "Failed to load authorised contact", description: message });
      });
  }, [id]);

  useEffect(() => {
    const loadTierOptions = async () => {
      const { data } = await supabaseBrowser
        .from("subscription")
        .select("tier, sort_order")
        .eq("is_active", true)
        .order("sort_order");
      const tiers = (data || [])
        .map((row) => (typeof row.tier === "string" ? row.tier.trim() : ""))
        .filter(Boolean);
      setTierOptions(Array.from(new Set(tiers)));
    };

    void loadTierOptions();
  }, []);

  useEffect(() => {
    const ownerId = restaurant?.owner_user_id;
    if (!ownerId) {
      setExistingCredEmail(null);
      return;
    }

    const loadCredentialEmail = async () => {
      try {
        const token = await getTokenClient();
        if (!token) return;
        const res = await fetch(`/api/admin-users?user_id=${ownerId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const payload = await res.json().catch(() => null);
        if (res.ok && payload?.user?.email) {
          setExistingCredEmail(payload.user.email);
          setCredentialEmail(payload.user.email);
        }
      } catch {
        // non-fatal: admin can still type a new email
      }
    };

    void loadCredentialEmail();
  }, [restaurant?.owner_user_id]);

  useEffect(() => {
    const loadMoodCategories = async () => {
      try {
        const response = await fetch(`${API_BASE}/api/moodcategories`, {
          method: "GET",
          cache: "no-store",
        });

        if (!response.ok) return;
        const payload = await response.json().catch(() => null);
        const moodTitles = Array.from(
          new Set(
            extractCategoryList(payload)
              .map((item) => item?.title)
              .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
              .map((value) => value.trim())
          )
        ).sort((left, right) => left.localeCompare(right));
        setMoodCategoryOptions(moodTitles);
      } catch {
        // Optional.
      }
    };

    void loadMoodCategories();
  }, []);

  const allMoodOptions = useMemo(() => {
    if (!restaurant) return moodCategoryOptions;
    return Array.from(new Set([...restaurant.mood_tags, ...moodCategoryOptions]));
  }, [restaurant, moodCategoryOptions]);

  const handleCancel = () => {
    if (!restaurantOriginal) return;
    setRestaurant(cloneRestaurant(restaurantOriginal));
    setDeals(dealsOriginal.map((deal) => ({ ...deal, tiers: deal.tiers.map((t) => ({ ...t })) })));
    setFoodImagesToAdd([]);
    setAmbienceImagesToAdd([]);
    setMenuImagesToAdd([]);
    setFoodImagesToDelete([]);
    setAmbienceImagesToDelete([]);
    setMenuImagesToDelete([]);
    setFoodImagesToReplace({});
    setAmbienceImagesToReplace({});
    setMenuImagesToReplace({});
    setContact(contactOriginal);
    setEditMode(false);
  };

  const handleSave = async () => {
    if (!restaurant) return;

    if ((restaurant.latitude == null) !== (restaurant.longitude == null)) {
      showToast({
        type: "error",
        title: "Latitude and longitude go together",
        description: "Fill in both (copy from Google Maps) or clear both.",
      });
      return;
    }

    const offerValidationError = validateRestaurantOffers(restaurant.offers, restaurantOriginal?.offers);
    if (offerValidationError) {
      showToast({
        type: "error",
        title: "Invalid offer details",
        description: offerValidationError,
      });
      return;
    }

    const dealValidationError = validateRestaurantDeals(deals, dealsOriginal);
    if (dealValidationError) {
      showToast({
        type: "error",
        title: "Invalid deal details",
        description: dealValidationError,
      });
      return;
    }

    if (
      restaurant.modification_available &&
      (!restaurant.modification_cutoff_minutes || restaurant.modification_cutoff_minutes <= 0)
    ) {
      showToast({
        type: "error",
        title: "Invalid modification cutoff",
        description: "Set Modification Cutoff to a value greater than 0.",
      });
      return;
    }

    if (
      restaurant.cancellation_available &&
      (!restaurant.cancellation_cutoff_minutes || restaurant.cancellation_cutoff_minutes <= 0)
    ) {
      showToast({
        type: "error",
        title: "Invalid cancellation cutoff",
        description: "Set Cancellation Cutoff to a value greater than 0.",
      });
      return;
    }

    setSaving(true);

    try {
      const foodReplacementEntries = Object.entries(foodImagesToReplace);
      const foodReplacedUrls = foodReplacementEntries.map(([url]) => url);
      const foodReplacementFiles = foodReplacementEntries.map(([_, file]) => file);

      const ambienceReplacementEntries = Object.entries(ambienceImagesToReplace);
      const ambienceReplacedUrls = ambienceReplacementEntries.map(([url]) => url);
      const ambienceReplacementFiles = ambienceReplacementEntries.map(([_, file]) => file);

      const menuReplacementEntries = Object.entries(menuImagesToReplace);
      const menuReplacedUrls = menuReplacementEntries.map(([url]) => url);
      const menuReplacementFiles = menuReplacementEntries.map(([_, file]) => file);

      await deleteRestaurantImages([
        ...foodImagesToDelete,
        ...ambienceImagesToDelete,
        ...menuImagesToDelete,
        ...foodReplacedUrls,
        ...ambienceReplacedUrls,
        ...menuReplacedUrls,
      ], restaurant.id);

      const [
        newFoodUrls,
        newAmbienceUrls,
        newMenuUrls,
        replacementFoodUrls,
        replacementAmbienceUrls,
        replacementMenuUrls,
      ] = await Promise.all([
        uploadRestaurantImages(restaurant.id, foodImagesToAdd, "food"),
        uploadRestaurantImages(restaurant.id, ambienceImagesToAdd, "ambience"),
        uploadRestaurantImages(restaurant.id, menuImagesToAdd, "menu"),
        foodReplacementFiles.length > 0 ? uploadRestaurantImages(restaurant.id, foodReplacementFiles, "food") : Promise.resolve([]),
        ambienceReplacementFiles.length > 0 ? uploadRestaurantImages(restaurant.id, ambienceReplacementFiles, "ambience") : Promise.resolve([]),
        menuReplacementFiles.length > 0 ? uploadRestaurantImages(restaurant.id, menuReplacementFiles, "menu") : Promise.resolve([]),
      ]);

      const foodReplacementMap: Record<string, string> = {};
      foodReplacedUrls.forEach((oldUrl, idx) => {
        foodReplacementMap[oldUrl] = replacementFoodUrls[idx];
      });
      const finalFoodImages = restaurant.food_images
        .filter((url) => !foodImagesToDelete.includes(url))
        .map((url) => foodReplacementMap[url] || url)
        .concat(newFoodUrls);

      const ambienceReplacementMap: Record<string, string> = {};
      ambienceReplacedUrls.forEach((oldUrl, idx) => {
        ambienceReplacementMap[oldUrl] = replacementAmbienceUrls[idx];
      });
      const finalAmbienceImages = restaurant.ambience_images
        .filter((url) => !ambienceImagesToDelete.includes(url))
        .map((url) => ambienceReplacementMap[url] || url)
        .concat(newAmbienceUrls);

      const menuReplacementMap: Record<string, string> = {};
      menuReplacedUrls.forEach((oldUrl, idx) => {
        menuReplacementMap[oldUrl] = replacementMenuUrls[idx];
      });
      const finalMenuImages = restaurant.menu
        .filter((url) => !menuImagesToDelete.includes(url))
        .map((url) => menuReplacementMap[url] || url)
        .concat(newMenuUrls);

      const coverImage = restaurant.cover_image || finalFoodImages[0] || finalAmbienceImages[0] || finalMenuImages[0] || null;

      const basePayload = buildRestaurantBasePayload({
        ...restaurant,
        cover_image: coverImage,
        booking_terms: bookingTermsToPayload(bookingTermsToTextarea(restaurant.booking_terms)),
      });
      // Only send the owner when it was edited here, so a stale tab can't wipe credentials created elsewhere.
      if (restaurant.owner_user_id === restaurantOriginal?.owner_user_id) {
        delete (basePayload as { owner_user_id?: unknown }).owner_user_id;
      }

      const relationsPayload = {
        cuisines: restaurant.cuisines,
        facilities: restaurant.facilities,
        highlights: restaurant.highlights,
        worth_visit: restaurant.worth_visit,
        mood_tags: restaurant.mood_tags,
        food_images: finalFoodImages,
        ambience_images: finalAmbienceImages,
        menu: finalMenuImages,
        offers: restaurant.offers,
        subscription: restaurant.subscription,
      };

      // Call API PATCH to update primary DB in a single request (bypasses RLS via service role)
      try {
        const token = await getTokenClient();
        if (!token) {
          throw new Error("Your session has expired. Please sign in again.");
        }
        {
          const relationsRows = {
            tags: buildTagRows(restaurant.id, relationsPayload),
            media: buildMediaRows(restaurant.id, relationsPayload),
            offers: buildOfferRows(restaurant.id, relationsPayload.offers),
            subscription: buildSubscriptionRows(restaurant.id, relationsPayload.subscription),
            opening_hours: restaurant.opening_hours ? buildOpeningHoursRows(restaurant.id, restaurant.opening_hours) : undefined,
          };


          const primaryRelationsRows = relationsRows;

          // Update primary database (both base fields and relation tables) in a single request
          const primaryRes = await fetch(`/api/restaurants/${restaurant.id}`, {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              basePayload,
              relations: primaryRelationsRows,
              syncPrimaryOnly: true,
            }),
          });
          if (!primaryRes.ok) {
            const errData = await primaryRes.json().catch(() => ({}));
            throw new Error(errData.error || errData.errors?.join(" | ") || "Failed to update restaurant details");
          }
        }
      } catch (patchErr) {
        console.error("Failed to sync updates to databases", patchErr);
        throw patchErr;
      }

      await replaceRestaurantDeals(restaurant.id, deals);
      await saveAuthorisedContact("restaurant", restaurant.id, contact);
      setContactOriginal(contact);
      const refreshedDeals = await fetchRestaurantDeals(restaurant.id);
      setDeals(refreshedDeals);
      setDealsOriginal(
        refreshedDeals.map((deal) => ({ ...deal, tiers: deal.tiers.map((t) => ({ ...t })) }))
      );

      // Refresh merged view so both DBs are reflected
      const refreshed = await fetchRestaurantDetailMerged(restaurant.id);
      setRestaurant(cloneRestaurant(refreshed));
      setRestaurantOriginal(cloneRestaurant(refreshed));
      setFoodImagesToAdd([]);
      setAmbienceImagesToAdd([]);
      setMenuImagesToAdd([]);
      setFoodImagesToDelete([]);
      setAmbienceImagesToDelete([]);
      setMenuImagesToDelete([]);
      setFoodImagesToReplace({});
      setAmbienceImagesToReplace({});
      setMenuImagesToReplace({});
      setEditMode(false);
      showToast({ type: "success", title: "Restaurant updated" });
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : typeof error === "object" && error !== null && "message" in error && typeof (error as { message?: unknown }).message === "string"
          ? (error as { message: string }).message
          : "Failed to save restaurant";
      showToast({
        type: "error",
        title: "Failed to save restaurant",
        description: message,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateCredentials = async () => {
    if (!restaurant?.owner_user_id) return;

    const email = credentialEmail.trim().toLowerCase();
    if (email && !email.includes("@")) {
      showToast({ type: "error", title: "Valid email is required" });
      return;
    }
    if (credentialPassword && credentialPassword.length < 6) {
      showToast({ type: "error", title: "Password must be at least 6 characters" });
      return;
    }
    if (!email && !credentialPassword) {
      showToast({ type: "error", title: "Enter a new email or password to update" });
      return;
    }

    setCreatingCredentials(true);
    try {
      const token = await getTokenClient();
      if (!token) throw new Error("Not logged in. Please login as admin/superadmin.");

      const response = await fetch("/api/admin-users", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          user_id: restaurant.owner_user_id,
          email: email || undefined,
          password: credentialPassword || undefined,
          role: "restaurantpartner",
        }),
      });

      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(payload?.error || "Failed to update credentials");
      }

      if (payload?.user?.email) setExistingCredEmail(payload.user.email);
      setCredentialPassword("");

      showToast({
        type: "success",
        title: "Credentials updated",
        description: "Partner login details have been changed.",
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Failed to update credentials";
      showToast({ type: "error", title: "Update credentials failed", description: message });
    } finally {
      setCreatingCredentials(false);
    }
  };

  const handleCreateCredentials = async () => {
    if (!restaurant) return;

    const email = credentialEmail.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      showToast({
        type: "error",
        title: "Valid email is required",
      });
      return;
    }

    if (!credentialPassword || credentialPassword.length < 6) {
      showToast({
        type: "error",
        title: "Password must be at least 6 characters",
      });
      return;
    }

    setCreatingCredentials(true);
    try {
      const token = await getTokenClient();
      if (!token) throw new Error("Not logged in. Please login as admin/superadmin.");

      const response = await fetch("/api/admin-users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          email,
          password: credentialPassword,
          full_name: restaurant.name,
          phone: restaurant.phone || undefined,
          role: "restaurantpartner",
        }),
      });

      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(payload?.error || "Failed to create credentials");
      }

      const userId = payload?.user?.id;
      if (!userId) {
        throw new Error("User created, but missing id");
      }

      const credsPayload = {
        owner_user_id: userId,
        created_creds: true,
        on_boarded: true,
      };

      const primaryRes = await fetch(`/api/restaurants/${restaurant.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          basePayload: credsPayload,
          syncPrimaryOnly: true,
        }),
      }).catch(() => null);
      if (!primaryRes?.ok) {
        const errData = await primaryRes?.json().catch(() => null);
        await fetch(`/api/admin-users/${userId}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => null);
        throw new Error(errData?.errors?.join(" | ") || errData?.error || "Login could not be linked to the restaurant");
      }

      const refreshed = await fetchRestaurantDetailMerged(restaurant.id);
      setRestaurant(cloneRestaurant(refreshed));
      setRestaurantOriginal(cloneRestaurant(refreshed));
      setCredentialEmail("");
      setCredentialPassword("");

      showToast({
        type: "success",
        title: "Credentials created",
        description: "Partner user created and restaurant marked as onboarded.",
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Failed to create credentials";
      showToast({
        type: "error",
        title: "Create credentials failed",
        description: message,
      });
    } finally {
      setCreatingCredentials(false);
    }
  };

  if (!restaurant) return <div className="p-6">Loading...</div>;

  return (
    <div className="w-full p-4 space-y-12">
      <div className="flex items-center justify-between border-b border-gray-300 pb-6">
        <div className="flex items-center gap-3">
          <button onClick={() => router.back()} className="p-2 rounded-md hover:bg-gray-100">
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-2xl font-semibold">{restaurant.name}</h1>
            <p className="text-sm text-gray-500">{restaurant.area}, {restaurant.city}</p>
          </div>
        </div>

        {!editMode ? (
          <Button onClick={() => setEditMode(true)}>Edit</Button>
        ) : (
          <div className="flex gap-3">
            <Button variant="outline" onClick={handleCancel} disabled={saving}>Cancel</Button>
            <Button onClick={handleSave} disabled={saving} className="bg-[#DA3224] text-white">
              {saving ? "Saving..." : "Save Changes"}
            </Button>
          </div>
        )}
      </div>

      <Section title="System" defaultOpen={true}>
        <Grid>
          <ToggleField label="Active" checked={restaurant.is_active} disabled={!editMode} onCheckedChange={(value) => setRestaurant({ ...restaurant, is_active: value })} />
          <ToggleField label="Onboarded" checked={restaurant.on_boarded} disabled={!editMode} onCheckedChange={(value) => setRestaurant({ ...restaurant, on_boarded: value })} />
          {isAdmin && (
            <Field label="Owner User ID">
              <Input className={inputClass} disabled={!editMode} value={restaurant.owner_user_id ?? ""} onChange={(e) => setRestaurant({ ...restaurant, owner_user_id: e.target.value || null })} />
            </Field>
          )}
        </Grid>
        {(
          <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-4 space-y-3">
            <h3 className="text-sm font-semibold text-amber-900">
              {restaurant.owner_user_id ? "Update Partner Credentials" : "Create Partner Credentials"}
            </h3>
            <p className="text-xs text-amber-800">
              {restaurant.owner_user_id
                ? `This restaurant already has a partner login${existingCredEmail ? ` (${existingCredEmail})` : ""}. Change the email and/or set a new password.`
                : "This restaurant is not onboarded yet. Create credentials to add user records in auth and public users."}
            </p>
            <Grid>
              <Field label="Partner Email">
                <Input
                  className={inputClass}
                  type="email"
                  value={credentialEmail}
                  onChange={(e) => setCredentialEmail(e.target.value)}
                  placeholder="partner@example.com"
                />
              </Field>
              <Field
                label={
                  restaurant.owner_user_id
                    ? "New Password (leave blank to keep current)"
                    : "Partner Password"
                }
              >
                <Input
                  className={inputClass}
                  type="password"
                  value={credentialPassword}
                  onChange={(e) => setCredentialPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                />
              </Field>
            </Grid>
            <div>
              <Button
                onClick={
                  restaurant.owner_user_id ? handleUpdateCredentials : handleCreateCredentials
                }
                disabled={creatingCredentials}
              >
                {creatingCredentials
                  ? restaurant.owner_user_id
                    ? "Updating..."
                    : "Creating..."
                  : restaurant.owner_user_id
                    ? "Update Credentials"
                    : "Create Credentials"}
              </Button>
            </div>
          </div>
        )}
      </Section>

      <Section title="Basic Information" defaultOpen={true}>
        <Grid>
          <Field label="Name">
            <Input className={inputClass} disabled={!editMode} value={restaurant.name} onChange={(e) => setRestaurant({ ...restaurant, name: e.target.value })} />
          </Field>
          <Field label="Phone">
            <Input className={inputClass} disabled={!editMode} value={restaurant.phone ?? ""} onChange={(e) => setRestaurant({ ...restaurant, phone: e.target.value })} />
          </Field>
          <Field label="City">
            <Input className={inputClass} disabled={!editMode} value={restaurant.city ?? ""} onChange={(e) => setRestaurant({ ...restaurant, city: e.target.value })} />
          </Field>
          <Field label="Area">
            <Input className={inputClass} disabled={!editMode} value={restaurant.area ?? ""} onChange={(e) => setRestaurant({ ...restaurant, area: e.target.value })} />
          </Field>
          <Field label="Latitude">
            <Input className={inputClass} type="number" step="0.000001" disabled={!editMode} value={restaurant.latitude ?? ""} onChange={(e) => setRestaurant({ ...restaurant, latitude: e.target.value ? Number(e.target.value) : null })} />
          </Field>
          <Field label="Longitude">
            <Input className={inputClass} type="number" step="0.000001" disabled={!editMode} value={restaurant.longitude ?? ""} onChange={(e) => setRestaurant({ ...restaurant, longitude: e.target.value ? Number(e.target.value) : null })} />
          </Field>
          <Field label="Cost For Two">
            <Input className={inputClass} type="number" disabled={!editMode} value={restaurant.cost_for_two ?? ""} onChange={(e) => setRestaurant({ ...restaurant, cost_for_two: e.target.value ? Number(e.target.value) : null })} />
          </Field>
          <Field label="Pure Veg">
            <div className="flex items-center gap-3 h-10">
              <Switch checked={restaurant.is_pure_veg} disabled={!editMode} onCheckedChange={(value) => setRestaurant({ ...restaurant, is_pure_veg: value })} />
              <span className="text-sm text-gray-700">Vegetarian restaurant</span>
            </div>
          </Field>
          <Field label="Merchant Plan">
            <select
              title="Merchant Plan"
              className={`${inputClass} w-full rounded-md px-3 py-2 text-sm`}
              disabled={!editMode}
              value={restaurant.merchant_plan}
              onChange={(e) =>
                setRestaurant({ ...restaurant, merchant_plan: e.target.value as MerchantPlan })
              }
            >
              {MERCHANT_PLAN_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <p className="mt-1 text-xs text-muted-foreground">
              {MERCHANT_PLAN_OPTIONS.find((o) => o.value === restaurant.merchant_plan)?.hint}
            </p>
          </Field>
          <Field label="Services enabled">
            <ServiceSwitches
              value={{
                discoverable: true,
                booking: restaurant.booking_enabled,
                payBill: restaurant.pay_bill_enabled,
              }}
              disabled={!editMode}
              lockPayBill={restaurant.merchant_plan !== "paid"}
              payBillLockReason="Pay bill needs the Paid partner plan. Change the Merchant Plan to Paid partner to turn it on."
              promoted={restaurant.is_promoted}
              onPromotedChange={(value) => setRestaurant({ ...restaurant, is_promoted: value })}
              cashbackEnabled={restaurant.cashback_enabled}
              onCashbackChange={(value) => setRestaurant({ ...restaurant, cashback_enabled: value, cashback_mode: value ? "on" : "off" })}
              dealsEnabled={restaurant.deals_enabled}
              onDealsChange={(value) => setRestaurant({ ...restaurant, deals_enabled: value })}
              dealsContent={
                <div className="space-y-4">
                  {restaurant.id ? <NfcTagCard kind="restaurant" merchantId={restaurant.id} /> : null}
                  <OffersEditor
                    offers={restaurant.offers}
                    restaurantId={restaurant.id}
                    disabled={!editMode}
                    onChange={(offers) => setRestaurant({ ...restaurant, offers })}
                  />
                </div>
              }
              onChange={(next) =>
                setRestaurant({
                  ...restaurant,
                  booking_enabled: next.booking,
                  booking_mode: next.booking === restaurant.booking_enabled ? restaurant.booking_mode : next.booking ? "on" : "off",
                  pay_bill_enabled: next.payBill,
                  service_level: togglesToServiceLevel(next),
                })
              }
            />
          </Field>
          <Field label="Cashback setting">
            <select
              className="h-10 w-full rounded-md border px-3 text-sm"
              disabled={!editMode}
              value={restaurant.cashback_mode ?? "inherit"}
              onChange={(e) => setRestaurant({ ...restaurant, cashback_mode: e.target.value as "inherit" | "on" | "off" })}
            >
              <option value="inherit">Follow global setting</option>
              <option value="on">Always on for this merchant</option>
              <option value="off">Always off for this merchant</option>
            </select>
            <p className="mt-1 text-xs text-muted-foreground">
              The global cashback switch is in Platform Settings. A merchant set to on or off ignores it.
            </p>
          </Field>
          <Field label="Table booking cashback">
            <select
              className="h-10 w-full rounded-md border px-3 text-sm"
              disabled={!editMode}
              value={restaurant.booking_reward_mode ?? "inherit"}
              onChange={(e) => setRestaurant({ ...restaurant, booking_reward_mode: e.target.value as "inherit" | "on" | "off" })}
            >
              <option value="inherit">Follow global setting</option>
              <option value="on">Always give booking cashback here</option>
              <option value="off">Never give booking cashback here</option>
            </select>
            <p className="mt-1 text-xs text-muted-foreground">
              Guests earn the booking cashback set in Platform Settings. The Earn Privé Credits master switch overrides this.
            </p>
          </Field>
          <Field label="Repeat rewards (stamps)">
            <select
              className="h-10 w-full rounded-md border px-3 text-sm"
              disabled={!editMode}
              value={restaurant.repeat_reward_mode ?? "inherit"}
              onChange={(e) => setRestaurant({ ...restaurant, repeat_reward_mode: e.target.value as "inherit" | "on" | "off" })}
            >
              <option value="inherit">Follow global setting</option>
              <option value="on">Always on for this restaurant</option>
              <option value="off">Always off for this restaurant</option>
            </select>
            <p className="mt-1 text-xs text-muted-foreground">
              The global repeat rewards switch is in Platform Settings. The restaurant still needs repeat rewards in its subscription.
            </p>
          </Field>
          <Field label="Book a table setting">
            <select
              className="h-10 w-full rounded-md border px-3 text-sm"
              disabled={!editMode}
              value={restaurant.booking_mode}
              onChange={(e) => setRestaurant({ ...restaurant, booking_mode: e.target.value as "inherit" | "on" | "off" })}
            >
              <option value="inherit">Follow global setting</option>
              <option value="on">Always on for this restaurant</option>
              <option value="off">Always off for this restaurant</option>
            </select>
            <p className="mt-1 text-xs text-muted-foreground">
              The global switch is in Platform Settings. A restaurant set to on or off ignores it.
            </p>
          </Field>
          {isSuperadmin && (
            <Field label="Order & Collect">
              <div className="flex items-center gap-3">
                <Switch
                  checked={restaurant.order_collect_enabled}
                  disabled={!editMode}
                  onCheckedChange={(value) => setRestaurant({ ...restaurant, order_collect_enabled: value })}
                />
                <span className="text-sm text-gray-700">
                  Pickup ordering from this restaurant&apos;s menu. Shows in the app only when the menu has available items.
                </span>
              </div>
            </Field>
          )}
          {restaurant.service_level !== "discoverable" && (
            <Field label="Booking type">
              <select
                title="Booking type"
                className={`${inputClass} w-full rounded-md px-3 py-2 text-sm`}
                disabled={!editMode}
                value={restaurant.booking_service_type}
                onChange={(e) =>
                  setRestaurant({
                    ...restaurant,
                    booking_service_type: e.target.value as BookingServiceType,
                  })
                }
              >
                {BOOKING_SERVICE_TYPE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
              <p className="mt-1 text-xs text-muted-foreground">
                {BOOKING_SERVICE_TYPE_OPTIONS.find((o) => o.value === restaurant.booking_service_type)?.hint}
              </p>
            </Field>
          )}
          {restaurant.merchant_plan === "paid" && (
            <>
              <Field label="Onboarding charge (MUR)">
                <Input
                  className={inputClass}
                  type="number"
                  min={0}
                  step="0.01"
                  disabled={!editMode}
                  value={restaurant.onboarding_charge ?? ""}
                  onChange={(e) => setRestaurant({ ...restaurant, onboarding_charge: e.target.value ? Number(e.target.value) : null })}
                />
              </Field>
              <Field label="Monthly charge (MUR)">
                <Input
                  className={inputClass}
                  type="number"
                  min={0}
                  step="0.01"
                  disabled={!editMode}
                  value={restaurant.monthly_charge ?? ""}
                  onChange={(e) => setRestaurant({ ...restaurant, monthly_charge: e.target.value ? Number(e.target.value) : null })}
                />
              </Field>
              <Field label="MDR (%)">
                <Input
                  className={inputClass}
                  type="number"
                  min={0}
                  step="0.01"
                  disabled={!editMode}
                  value={restaurant.mdr_rate ?? ""}
                  onChange={(e) => setRestaurant({ ...restaurant, mdr_rate: e.target.value ? Number(e.target.value) : null })}
                />
              </Field>
              <Field label="MDR agreed to CIM (%)">
                <Input
                  className={inputClass}
                  type="number"
                  min={0}
                  step="0.01"
                  disabled={!editMode}
                  value={restaurant.mdr_agreed_cim ?? ""}
                  onChange={(e) => setRestaurant({ ...restaurant, mdr_agreed_cim: e.target.value ? Number(e.target.value) : null })}
                />
              </Field>
            </>
          )}
          {restaurant.merchant_plan === "paid" && (
            <>
              <Field label="Total Rate charged to merchant (%)">
                <Input
                  className={inputClass}
                  type="number"
                  min={0}
                  step="0.01"
                  disabled={!editMode}
                  value={restaurant.merchant_total_rate ?? ""}
                  onChange={(e) => setRestaurant({ ...restaurant, merchant_total_rate: e.target.value ? Number(e.target.value) : null })}
                />
              </Field>
              <Field label="Merchant reward contribution (%)">
                <Input
                  className={inputClass}
                  type="number"
                  min={0}
                  step="0.01"
                  disabled={!editMode}
                  value={restaurant.merchant_reward_rate ?? ""}
                  onChange={(e) => setRestaurant({ ...restaurant, merchant_reward_rate: e.target.value ? Number(e.target.value) : null })}
                />
              </Field>
            </>
          )}
        </Grid>
        <Field label="Full Address">
          <Textarea className={inputClass} disabled={!editMode} value={restaurant.full_address ?? ""} onChange={(e) => setRestaurant({ ...restaurant, full_address: e.target.value })} />
        </Field>
        <Field label="Description">
          <Textarea className={inputClass} disabled={!editMode} value={restaurant.description ?? ""} onChange={(e) => setRestaurant({ ...restaurant, description: e.target.value })} />
        </Field>
      </Section>

      <Section title="Master & Branches">
        <RestaurantAccessPanel restaurantId={restaurant.id} />
      </Section>

      <Section title="Business Registration" defaultOpen={true}>
        <BusinessRegistrationFields
          disabled={!editMode}
          value={{ brn: restaurant.brn, registered_name: restaurant.registered_name, ...contact }}
          onChange={({ brn, registered_name, ...rest }) => {
            setRestaurant({ ...restaurant, brn, registered_name });
            setContact(rest);
          }}
        />
      </Section>

      <Section title="Cuisine & Tags">
        <Grid>
          <Field label="Cuisines">
            <Input className={inputClass} disabled={!editMode} value={restaurant.cuisines.join(", ")} onChange={(e) => setRestaurant({ ...restaurant, cuisines: commaSeparatedToArray(e.target.value) })} />
          </Field>
          <Field label="Mood Tags">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" disabled={!editMode} className="w-full justify-between bg-white border-gray-300">
                  {restaurant.mood_tags.length ? `${restaurant.mood_tags.length} mood tags selected` : "Select mood tags"}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" sideOffset={6} className="z-[9999] w-[420px] max-w-[calc(100vw-2rem)] max-h-72 overflow-y-auto rounded-md border border-gray-300 bg-white shadow-xl">
                {allMoodOptions.map((mood) => (
                  <DropdownMenuCheckboxItem
                    key={mood}
                    checked={restaurant.mood_tags.includes(mood)}
                    onCheckedChange={(checked) =>
                      setRestaurant({
                        ...restaurant,
                        mood_tags:
                          checked === true
                            ? restaurant.mood_tags.includes(mood)
                              ? restaurant.mood_tags
                              : [...restaurant.mood_tags, mood]
                            : restaurant.mood_tags.filter((value) => value !== mood),
                      })
                    }
                  >
                    {mood}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </Field>
        </Grid>
      </Section>

      <Section title="Facilities">
        <div className="grid grid-cols-2 gap-3">
          {FACILITY_OPTIONS.map((facility) => {
            const checked = restaurant.facilities.includes(facility);
            return (
              <label key={facility} className="flex gap-2 items-center text-sm">
                <input
                  type="checkbox"
                  disabled={!editMode}
                  checked={checked}
                  onChange={(e) =>
                    setRestaurant({
                      ...restaurant,
                      facilities: e.target.checked
                        ? [...restaurant.facilities, facility]
                        : restaurant.facilities.filter((value) => value !== facility),
                    })
                  }
                />
                {facility}
              </label>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-6">
          <Field label="Highlights">
            <Textarea className={inputClass} disabled={!editMode} value={restaurant.highlights.join(", ")} onChange={(e) => setRestaurant({ ...restaurant, highlights: commaSeparatedToArray(e.target.value) })} />
          </Field>
          <Field label="Worth Visit">
            <Textarea className={inputClass} disabled={!editMode} value={restaurant.worth_visit.join(", ")} onChange={(e) => setRestaurant({ ...restaurant, worth_visit: commaSeparatedToArray(e.target.value) })} />
          </Field>
        </div>
      </Section>

      <Section title="Booking & Reservation">
        <Grid>
          <ToggleField label="Booking Enabled (from Services enabled)" checked={restaurant.service_level !== "discoverable"} disabled onCheckedChange={() => {}} />
          <Field label="Avg Duration (minutes)">
            <Input className={inputClass} type="number" disabled={!editMode} value={restaurant.avg_duration_minutes ?? ""} onChange={(e) => setRestaurant({ ...restaurant, avg_duration_minutes: e.target.value ? Number(e.target.value) : null })} />
          </Field>
          <Field label="Max Bookings Per Slot">
            <Input className={inputClass} type="number" disabled={!editMode} value={restaurant.max_bookings_per_slot ?? ""} onChange={(e) => setRestaurant({ ...restaurant, max_bookings_per_slot: e.target.value ? Number(e.target.value) : null })} />
          </Field>
          <Field label="Advance Booking Days">
            <Input className={inputClass} type="number" disabled={!editMode} value={restaurant.advance_booking_days ?? ""} onChange={(e) => setRestaurant({ ...restaurant, advance_booking_days: e.target.value ? Number(e.target.value) : null })} />
          </Field>
          <ToggleField label="Modification Available" checked={restaurant.modification_available} disabled={!editMode} onCheckedChange={(value) => setRestaurant({ ...restaurant, modification_available: value, modification_cutoff_minutes: value ? restaurant.modification_cutoff_minutes : null })} />
          <Field label="Modification Cutoff">
            <Input className={inputClass} type="number" disabled={!editMode} value={restaurant.modification_cutoff_minutes ?? ""} onChange={(e) => setRestaurant({ ...restaurant, modification_cutoff_minutes: e.target.value ? Number(e.target.value) : null })} />
          </Field>
          <ToggleField label="Cancellation Available" checked={restaurant.cancellation_available} disabled={!editMode} onCheckedChange={(value) => setRestaurant({ ...restaurant, cancellation_available: value, cancellation_cutoff_minutes: value ? restaurant.cancellation_cutoff_minutes : null })} />
          <Field label="Cancellation Cutoff">
            <Input className={inputClass} type="number" disabled={!editMode} value={restaurant.cancellation_cutoff_minutes ?? ""} onChange={(e) => setRestaurant({ ...restaurant, cancellation_cutoff_minutes: e.target.value ? Number(e.target.value) : null })} />
          </Field>
          <ToggleField label="Cover Charge Enabled" checked={restaurant.cover_charge_enabled} disabled={!editMode} onCheckedChange={(value) => setRestaurant({ ...restaurant, cover_charge_enabled: value, cover_charge_amount: value ? restaurant.cover_charge_amount : null })} />
          <Field label="Cover Charge Amount">
            <Input className={inputClass} type="number" step="0.01" disabled={!editMode} value={restaurant.cover_charge_amount ?? ""} onChange={(e) => setRestaurant({ ...restaurant, cover_charge_amount: e.target.value ? Number(e.target.value) : null })} />
          </Field>
        </Grid>
        <Field label="Booking Terms">
          <Textarea className={inputClass} disabled={!editMode} value={bookingTermsToTextarea(restaurant.booking_terms)} onChange={(e) => setRestaurant({ ...restaurant, booking_terms: bookingTermsToPayload(e.target.value) || [] })} />
        </Field>
      </Section>

      <Section title="MiPS Payments">
        <MipsCredentialsPanel kind="restaurant" merchantId={restaurant.id} canEdit={isAdmin} />
      </Section>

      <Section title="XL-ENT POS (CashMag)">
        <XlentPosPanel restaurantId={restaurant.id} canEdit={isAdmin} />
      </Section>

      <Section title="Media">
        <EditableImageSection
          title="Food Images"
          images={restaurant.food_images.filter((url) => !foodImagesToDelete.includes(url))}
          galleryToReplace={foodImagesToReplace}
          onReplace={(url, file) => setFoodImagesToReplace({ ...foodImagesToReplace, [url]: file })}
          files={foodImagesToAdd}
          onAdd={(newFiles) => setFoodImagesToAdd([...foodImagesToAdd, ...newFiles])}
          onRemoveAdded={(idx) => setFoodImagesToAdd(foodImagesToAdd.filter((_, i) => i !== idx))}
          onDelete={(url) => {
            setFoodImagesToDelete((previous) => [...previous, url]);
            if (foodImagesToReplace[url]) {
              const next = { ...foodImagesToReplace };
              delete next[url];
              setFoodImagesToReplace(next);
            }
          }}
          disabled={!editMode}
          coverImage={restaurant.cover_image}
          onSetCover={(url) => setRestaurant({ ...restaurant, cover_image: url })}
        />
        <div className="mt-6 pt-6 border-t border-slate-100">
          <EditableImageSection
            title="Ambience Images"
            images={restaurant.ambience_images.filter((url) => !ambienceImagesToDelete.includes(url))}
            galleryToReplace={ambienceImagesToReplace}
            onReplace={(url, file) => setAmbienceImagesToReplace({ ...ambienceImagesToReplace, [url]: file })}
            files={ambienceImagesToAdd}
            onAdd={(newFiles) => setAmbienceImagesToAdd([...ambienceImagesToAdd, ...newFiles])}
            onRemoveAdded={(idx) => setAmbienceImagesToAdd(ambienceImagesToAdd.filter((_, i) => i !== idx))}
            onDelete={(url) => {
              setAmbienceImagesToDelete((previous) => [...previous, url]);
              if (ambienceImagesToReplace[url]) {
                const next = { ...ambienceImagesToReplace };
                delete next[url];
                setAmbienceImagesToReplace(next);
              }
            }}
            disabled={!editMode}
            coverImage={restaurant.cover_image}
            onSetCover={(url) => setRestaurant({ ...restaurant, cover_image: url })}
          />
        </div>
        <div className="mt-6 pt-6 border-t border-slate-100">
          <EditableImageSection
            title="Menu Images"
            images={restaurant.menu.filter((url) => !menuImagesToDelete.includes(url))}
            galleryToReplace={menuImagesToReplace}
            onReplace={(url, file) => setMenuImagesToReplace({ ...menuImagesToReplace, [url]: file })}
            files={menuImagesToAdd}
            onAdd={(newFiles) => setMenuImagesToAdd([...menuImagesToAdd, ...newFiles])}
            onRemoveAdded={(idx) => setMenuImagesToAdd(menuImagesToAdd.filter((_, i) => i !== idx))}
            onDelete={(url) => {
              setMenuImagesToDelete((previous) => [...previous, url]);
              if (menuImagesToReplace[url]) {
                const next = { ...menuImagesToReplace };
                delete next[url];
                setMenuImagesToReplace(next);
              }
            }}
            disabled={!editMode}
          />
        </div>
      </Section>

      <Section title="Menu Items & OCR Verification">
        <MenuOcrEditor
          restaurantId={restaurant.id}
          apiBase={API_BASE}
          menuImages={restaurant.menu.filter((url) => !menuImagesToDelete.includes(url))}
          savedMenuJson={restaurant.menu_json}
          onSaved={(updatedMenuJson) =>
            setRestaurant((prev) => (prev ? { ...prev, menu_json: updatedMenuJson } : prev))
          }
        />
      </Section>

      <Section title="Offers">
        {restaurant.id ? <div className="mb-4"><NfcTagCard kind="restaurant" merchantId={restaurant.id} /></div> : null}
        <OffersEditor
          offers={restaurant.offers}
          restaurantId={restaurant.id}
          disabled={!editMode}
          onChange={(offers) => setRestaurant({ ...restaurant, offers })}
        />
      </Section>

      <Section title="Cashback Boost">
        <MerchantBoostsPanel
          entityType="RESTAURANT"
          entityId={restaurant.id}
          merchantName={restaurant.name}
        />
      </Section>

      <Section title="Deals">
        <DealsSection
          restaurantId={restaurant.id}
          deals={deals}
          onChange={setDeals}
          editMode={editMode}
          tierOptions={tierOptions}
        />
      </Section>

      <Section title="Subscription">
        <Grid>
          <Field label="Plan Code">
            <Input className={inputClass} disabled={!editMode} value={restaurant.subscription?.plan_code || ""} onChange={(e) => setRestaurant({ ...restaurant, subscription: { ...(restaurant.subscription || defaultSubscription()), plan_code: e.target.value } })} />
          </Field>
          <Field label="Status">
            <Input className={inputClass} disabled={!editMode} value={restaurant.subscription?.status || ""} onChange={(e) => setRestaurant({ ...restaurant, subscription: { ...(restaurant.subscription || defaultSubscription()), status: e.target.value } })} />
          </Field>
          <Field label="Starts At">
            <Input className={inputClass} disabled={!editMode} type="datetime-local" value={restaurant.subscription?.starts_at || ""} onChange={(e) => setRestaurant({ ...restaurant, subscription: { ...(restaurant.subscription || defaultSubscription()), starts_at: e.target.value } })} />
          </Field>
          <Field label="Expires At">
            <Input className={inputClass} disabled={!editMode} type="datetime-local" value={restaurant.subscription?.expires_at || ""} onChange={(e) => setRestaurant({ ...restaurant, subscription: { ...(restaurant.subscription || defaultSubscription()), expires_at: e.target.value } })} />
          </Field>
          <ToggleField label="Unlock all" checked={!!restaurant.subscription?.unlock_all} disabled={!editMode} onCheckedChange={(value) => setRestaurant({ ...restaurant, subscription: { ...(restaurant.subscription || defaultSubscription()), unlock_all: value } })} />
          <ToggleField label="Time slot enabled" checked={!!restaurant.subscription?.time_slot_enabled} disabled={!editMode} onCheckedChange={(value) => setRestaurant({ ...restaurant, subscription: { ...(restaurant.subscription || defaultSubscription()), time_slot_enabled: value } })} />
          <ToggleField label="Repeat rewards enabled" checked={!!restaurant.subscription?.repeat_rewards_enabled} disabled={!editMode} onCheckedChange={(value) => setRestaurant({ ...restaurant, subscription: { ...(restaurant.subscription || defaultSubscription()), repeat_rewards_enabled: value } })} />
          <ToggleField label="Dish discounts enabled" checked={!!restaurant.subscription?.dish_discounts_enabled} disabled={!editMode} onCheckedChange={(value) => setRestaurant({ ...restaurant, subscription: { ...(restaurant.subscription || defaultSubscription()), dish_discounts_enabled: value } })} />
        </Grid>
      </Section>

      <Section title="Ratings (Computed from Reviews)">
        <Grid>
          <ReadOnly label="Overall" value={restaurant.rating} />
          <ReadOnly label="Food" value={restaurant.food_rating} />
          <ReadOnly label="Service" value={restaurant.service_rating} />
          <ReadOnly label="Ambience" value={restaurant.ambience_rating} />
          <ReadOnly label="Drinks" value={restaurant.drinks_rating} />
          <ReadOnly label="Crowd" value={restaurant.crowd_rating} />
          <ReadOnly label="Total Ratings" value={restaurant.total_ratings} />
          <ReadOnly label="Subscribed Plan" value={restaurant.subscribed_plan} />
        </Grid>
      </Section>


    </div>
  );
}

const Section = ({ title, children, defaultOpen = false }: { title: string; children: ReactNode; defaultOpen?: boolean }) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  return (
    <section className="space-y-4 border border-gray-100 rounded-xl bg-white p-4 shadow-[0_1px_3px_0_rgba(0,0,0,0.05)] transition-all duration-200">
      <div
        className="flex justify-between items-center cursor-pointer select-none group"
        onClick={() => setIsOpen(!isOpen)}
      >
        <h2 className="text-lg font-semibold text-gray-900 group-hover:text-indigo-600 transition-colors">
          {title}
        </h2>
        <div className="p-1 rounded-lg hover:bg-gray-100 transition-colors">
          {isOpen ? (
            <ChevronUp className="h-5 w-5 text-gray-500" />
          ) : (
            <ChevronDown className="h-5 w-5 text-gray-500" />
          )}
        </div>
      </div>
      {isOpen && (
        <div className="pt-4 border-t border-gray-100">
          {children}
        </div>
      )}
    </section>
  );
};

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="space-y-1">
    <label className="text-xs text-gray-500 uppercase">{label}</label>
    {children}
  </div>
);

const Grid = ({ children }: { children: ReactNode }) => (
  <div className="grid grid-cols-2 gap-6">{children}</div>
);

const ReadOnly = ({ label, value }: { label: string; value: unknown }) => (
  <div>
    <label className="text-xs text-gray-500 uppercase">{label}</label>
    <div className="text-sm font-medium">{typeof value === "string" || typeof value === "number" ? value : value == null ? "-" : String(value)}</div>
  </div>
);

function ToggleField({
  label,
  checked,
  disabled,
  onCheckedChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onCheckedChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between rounded-md border border-gray-200 px-3 py-2">
      <span className="text-sm">{label}</span>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onCheckedChange} />
    </div>
  );
}

function EditableImageSection({
  title,
  images,
  galleryToReplace,
  onReplace,
  onDelete,
  files,
  onAdd,
  onRemoveAdded,
  disabled,
  coverImage,
  onSetCover,
}: {
  title: string;
  images: string[];
  galleryToReplace: Record<string, File>;
  onReplace: (url: string, file: File) => void;
  onDelete: (url: string) => void;
  files: File[];
  onAdd: (files: File[]) => void;
  onRemoveAdded: (index: number) => void;
  disabled: boolean;
  coverImage?: string | null;
  onSetCover?: (url: string) => void;
}) {
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  const allPreviewUrls = useMemo(() => {
    const existing = images.map((src) => {
      const replacementFile = galleryToReplace[src];
      return replacementFile ? URL.createObjectURL(replacementFile) : src;
    });
    const added = files.map((file) => URL.createObjectURL(file));
    return [...existing, ...added];
  }, [images, galleryToReplace, files]);

  useEffect(() => {
    if (viewerIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setViewerIndex(null);
      if (e.key === "ArrowLeft") {
        setViewerIndex((prev) =>
          prev === null ? null : (prev - 1 + allPreviewUrls.length) % allPreviewUrls.length
        );
      }
      if (e.key === "ArrowRight") {
        setViewerIndex((prev) =>
          prev === null ? null : (prev + 1) % allPreviewUrls.length
        );
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [viewerIndex, allPreviewUrls.length]);

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-medium text-gray-700">{title}</h3>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {/* Render existing images */}
        {images.map((src: string, i: number) => {
          const displaySrc = allPreviewUrls[i] || src;
          const isCover = !!onSetCover && src === coverImage;

          return (
            <div key={src} className={`relative h-32 rounded-xl overflow-hidden border bg-slate-50 shadow-sm group ${isCover ? "ring-2 ring-orange-500" : "border-slate-200"}`}>
              <img src={displaySrc} className="w-full h-full object-cover" alt={`${title} ${i + 1}`} />

              {isCover && (
                <span className="absolute top-2 left-2 bg-orange-500 text-white text-[10px] font-semibold rounded px-1.5 py-0.5">Cover</span>
              )}

              {/* Always-available View Image (Eye) icon */}
              <button
                type="button"
                onClick={() => setViewerIndex(i)}
                title="View image"
                className="absolute top-2 right-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 shadow-sm transition"
              >
                <Eye className="h-3.5 w-3.5" />
              </button>

              {!disabled && (
                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity duration-150 flex flex-col items-center justify-center gap-1.5 p-2">
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setViewerIndex(i)}
                      className="bg-white text-slate-800 hover:bg-slate-100 px-2 py-1 rounded-lg text-[10px] font-semibold shadow-sm transition inline-flex items-center gap-1"
                    >
                      <Eye className="h-3 w-3" />
                      View
                    </button>
                    <label className="cursor-pointer bg-white text-slate-800 hover:bg-slate-100 px-2 py-1 rounded-lg text-[10px] font-semibold shadow-sm transition">
                      Edit
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) onReplace(src, file);
                          e.target.value = "";
                        }}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => onDelete(src)}
                      className="bg-red-600 hover:bg-red-700 text-white px-2 py-1 rounded-lg text-[10px] font-semibold shadow-sm transition"
                    >
                      Delete
                    </button>
                  </div>
                  {onSetCover && !isCover && (
                    <button
                      type="button"
                      onClick={() => onSetCover(src)}
                      className="bg-orange-500 hover:bg-orange-600 text-white px-2 py-1 rounded-lg text-[10px] font-semibold shadow-sm transition w-full text-center"
                    >
                      Set as Cover
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* Render newly added images */}
        {files.map((file, idx) => {
          const previewIdx = images.length + idx;
          return (
            <div key={idx} className="relative h-32 rounded-xl overflow-hidden border border-slate-200 group bg-slate-50 shadow-sm">
              <img src={allPreviewUrls[previewIdx]} className="w-full h-full object-cover" alt={`New upload ${idx + 1}`} />
              <button
                type="button"
                onClick={() => setViewerIndex(previewIdx)}
                title="View image"
                className="absolute top-2 right-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 shadow-sm transition"
              >
                <Eye className="h-3.5 w-3.5" />
              </button>
              {!disabled && (
                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity duration-150 flex items-center justify-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setViewerIndex(previewIdx)}
                    className="bg-white hover:bg-slate-100 text-slate-800 px-2.5 py-1 rounded-lg text-[11px] font-semibold shadow-sm transition inline-flex items-center gap-1"
                  >
                    <Eye className="h-3 w-3" />
                    View
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveAdded(idx)}
                    className="bg-red-600 hover:bg-red-700 text-white px-2.5 py-1 rounded-lg text-[11px] font-semibold shadow-sm transition"
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>
          );
        })}

        {/* Render Add Card beside the gallery grid */}
        {!disabled && (
          <label className="border-2 border-dashed border-slate-300 hover:border-slate-400 rounded-xl h-32 flex flex-col items-center justify-center cursor-pointer hover:bg-slate-50/50 transition duration-150 group">
            <svg className="w-6 h-6 text-slate-400 group-hover:text-slate-500 transition-colors duration-150" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
            </svg>
            <span className="mt-1 text-xs text-slate-500 font-medium group-hover:text-slate-600 transition-colors duration-150">Add Picture</span>
            <input
              type="file"
              multiple
              accept="image/*"
              onChange={(e) => {
                const filesToAdd = Array.from(e.target.files || []);
                if (filesToAdd.length) onAdd(filesToAdd);
                e.target.value = "";
              }}
              className="hidden"
            />
          </label>
        )}
      </div>

      {images.length === 0 && files.length === 0 && disabled && (
        <p className="text-sm text-slate-400 italic">No images uploaded.</p>
      )}

      {/* Full-size View Image Lightbox Modal */}
      {viewerIndex !== null && allPreviewUrls[viewerIndex] && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setViewerIndex(null)}
        >
          <div
            className="relative max-w-5xl w-full flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex w-full items-center justify-between text-white">
              <span className="text-sm font-medium">
                {title} ({viewerIndex + 1} / {allPreviewUrls.length})
              </span>
              <button
                type="button"
                onClick={() => setViewerIndex(null)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 transition"
                title="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="relative flex w-full items-center justify-center">
              {allPreviewUrls.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setViewerIndex((viewerIndex - 1 + allPreviewUrls.length) % allPreviewUrls.length)
                  }
                  className="absolute left-2 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/85 transition"
                  title="Previous"
                >
                  <ChevronLeft className="h-6 w-6" />
                </button>
              )}

              <img
                src={allPreviewUrls[viewerIndex]}
                alt={`${title} preview ${viewerIndex + 1}`}
                className="max-h-[82vh] max-w-full rounded-xl object-contain bg-black/40 shadow-2xl"
              />

              {allPreviewUrls.length > 1 && (
                <button
                  type="button"
                  onClick={() => setViewerIndex((viewerIndex + 1) % allPreviewUrls.length)}
                  className="absolute right-2 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/85 transition"
                  title="Next"
                >
                  <ChevronRight className="h-6 w-6" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
