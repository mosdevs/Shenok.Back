# Shenok Backend - API Implementation Roadmap

**Project:** Shenok Podcast Platform
**Generated:** 2026-12-08
**Stitch Project:** projects/7899993151646112928 ("شنوک: طراحی صفحه اصلی شنوک")
**Frontend Screens:** 11 designed screens ready for integration

---

## 📊 Current State Summary

| Category | Implemented | Missing | Total |
|----------|-------------|---------|-------|
| **Identity/Auth** | 10 endpoints | 0 | 10 |
| **Content (Pages/Voices)** | 11 endpoints | 0 | 11 |
| **Playback/Streaming** | 4 endpoints | 6 | 10 |
| **Waveforms/Scans** | 4 endpoints | 0 | 4 |
| **Engagement (Internal)** | 5 endpoints | 0 | 5 |
| **Home/Explore/Feed** | 0 | 6 | 6 |
| **Library/My Content** | 0 | 6 | 6 |
| **Search & Discovery** | 0 | 4 | 4 |
| **Profile/Social** | 0 | 7 | 7 |
| **Episode Interactions** | 0 | 8 | 8 |
| **Playback Enhancements** | 0 | 4 | 4 |
| **Settings/Preferences** | 0 | 6 | 6 |
| **Creator Dashboard** | 0 | 3 | 3 |
| **TOTAL** | **34** | **44** | **78** |

---

## 🎯 Implementation Phases (Priority Order)

### Phase 1: Home & Explore Feed (Week 1-2) 🔴 **CRITICAL**
*Required for: Home screen, Category screen, Explore tab*

| # | Endpoint | Method | Description | Frontend Screen |
|---|----------|--------|-------------|-----------------|
| 1.1 | `/home/feed` | GET | Aggregated feed: hero banner, categories, popular, trending, continue listening | Home |
| 1.2 | `/categories` | GET | List all categories with metadata (icon, description, podcast count) | Home, Explore |
| 1.3 | `/categories/{id}/podcasts` | GET | Paginated podcasts in a category (query: page, limit, sort) | Category |
| 1.4 | `/podcasts/popular` | GET | Top podcasts by subscriber count/plays | Home |
| 1.5 | `/podcasts/trending` | GET | Trending podcasts (velocity-based algorithm) | Home |
| 1.6 | `/search/suggestions` | GET | Autocomplete suggestions for search input | Home, Search |

**Dependencies:** Content Service (Pages), Engagement Service (counters)
**Estimated Effort:** 8-12 story points

---

### Phase 2: Library & My Content (Week 2-3) 🔴 **CRITICAL**
*Required for: Library screen (Downloads, Favorites, Subscribed, History, Playlists)*

| # | Endpoint | Method | Description | Frontend Screen |
|---|----------|--------|-------------|-----------------|
| 2.1 | `/library/downloads` | GET | User's downloaded episodes (with progress, expiry) | Library |
| 2.2 | `/library/favorites` | GET | User's liked/bookmarked episodes | Library |
| 2.3 | `/library/subscribed` | GET | Subscribed podcasts with new episode indicators | Library |
| 2.4 | `/library/history` | GET | Recently played episodes with progress | Library |
| 2.5 | `/library/playlists` | GET | User's custom playlists | Library |
| 2.6 | `/library/playlists` | POST | Create new playlist | Library |
| 2.7 | `/library/playlists/{id}` | PUT | Update playlist metadata | Library |
| 2.8 | `/library/playlists/{id}` | DELETE | Delete playlist | Library |
| 2.9 | `/library/playlists/{id}/episodes` | POST | Add episode to playlist | Library |
| 2.10 | `/library/playlists/{id}/episodes/{epId}` | DELETE | Remove episode from playlist | Library |

**Dependencies:** Engagement Service (progress, follows), Content Service (voices)
**Estimated Effort:** 13-18 story points

---

### Phase 3: Search & Discovery (Week 3) 🟠 **HIGH**
*Required for: Search Results screen, Search autocomplete*

| # | Endpoint | Method | Description | Frontend Screen |
|---|----------|--------|-------------|-----------------|
| 3.1 | `/search` | GET | Full-text search across podcasts, episodes, creators (query, filters, pagination) | Search Results |
| 3.2 | `/search/recent` | GET | User's recent search queries | Search Results |
| 3.3 | `/search/recent` | DELETE | Clear recent searches | Search Results |
| 3.4 | `/search/trending` | GET | Trending search terms platform-wide | Search Results |
| 3.5 | `/search/save` | POST | Save a search query for alerts | Search Results |

**Dependencies:** Content Service (full-text search), Search index (Elasticsearch/Meilisearch)
**Estimated Effort:** 8-10 story points

---

### Phase 4: Profile & Social (Week 3-4) 🟠 **HIGH**
*Required for: Profile screen, Public profiles, Notifications*

| # | Endpoint | Method | Description | Frontend Screen |
|---|----------|--------|-------------|-----------------|
| 4.1 | `/users/{id}/stats` | GET | Listening hours, followers, following, badges count | Profile |
| 4.2 | `/users/{id}/followers` | GET | Paginated followers list | Profile |
| 4.3 | `/users/{id}/following` | GET | Paginated following list (users + podcasts) | Profile |
| 4.4 | `/users/{id}/boards` | GET | User's curated collections/boards | Profile |
| 4.5 | `/users/{id}/boards` | POST | Create new board | Profile |
| 4.6 | `/users/{id}/boards/{boardId}` | PUT | Update board | Profile |
| 4.7 | `/users/{id}/boards/{boardId}` | DELETE | Delete board | Profile |
| 4.8 | `/users/{id}/boards/{boardId}/episodes` | POST | Add episode to board | Profile |
| 4.9 | `/users/{id}/badges` | GET | Earned badges/achievements | Profile |
| 4.10 | `/notifications` | GET | Paginated notifications (new episodes, mentions, etc.) | Profile, Global |
| 4.11 | `/notifications/{id}/read` | PATCH | Mark notification as read | Profile |
| 4.12 | `/notifications/read-all` | POST | Mark all as read | Profile |
| 4.13 | `/users/{id}/follow` | POST | Follow user | Profile |
| 4.14 | `/users/{id}/follow` | DELETE | Unfollow user | Profile |

**Dependencies:** Identity Service, Engagement Service (follows), Content Service
**Estimated Effort:** 15-20 story points

---

### Phase 5: Episode Interactions (Week 4) 🔴 **CRITICAL**
*Required for: Episode Player, Episode cards in all feeds*

| # | Endpoint | Method | Description | Frontend Screen |
|---|----------|--------|-------------|-----------------|
| 5.1 | `/episodes/{id}/like` | POST | Like/favorite an episode | Player, Library, Feed |
| 5.2 | `/episodes/{id}/like` | DELETE | Unlike episode | Player, Library |
| 5.3 | `/episodes/{id}/bookmark` | POST | Bookmark/save episode | Player, Library |
| 5.4 | `/episodes/{id}/bookmark` | DELETE | Remove bookmark | Player, Library |
| 5.5 | `/episodes/{id}/download` | POST | Request download (returns download ID) | Player, Library |
| 5.6 | `/episodes/{id}/download/status` | GET | Check download progress/status | Library (Downloads) |
| 5.7 | `/episodes/{id}/download` | DELETE | Cancel/remove download | Library |
| 5.8 | `/episodes/{id}/share` | POST | Generate deep link/share token | Player |
| 5.9 | `/episodes/{id}/comments` | GET | Episode comments (paginated) | Player |
| 5.10 | `/episodes/{id}/comments` | POST | Add comment | Player |
| 5.11 | `/episodes/{id}/comments/{commentId}` | DELETE | Delete own comment | Player |
| 5.12 | `/episodes/{id}/rate` | POST | Rate episode (1-5 stars) | Player |

**Dependencies:** Engagement Service, Content Service, File Storage (for downloads)
**Estimated Effort:** 12-15 story points

---

### Phase 6: Playback Enhancements (Week 4-5) 🟠 **HIGH**
*Required for: Full Player screen, Mini-player, Queue management*

| # | Endpoint | Method | Description | Frontend Screen |
|---|----------|--------|-------------|-----------------|
| 6.1 | `/playback/queue` | GET | Current playback queue (ordered episodes) | Player, Mini-player |
| 6.2 | `/playback/queue` | POST | Replace/update entire queue | Player |
| 6.3 | `/playback/queue/{position}` | DELETE | Remove episode from queue | Player |
| 6.4 | `/playback/queue/reorder` | PUT | Reorder queue items | Player |
| 6.5 | `/playback/speed-options` | GET | Available playback speeds [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3] | Player |
| 6.6 | `/playback/sleep-timer` | GET | Current sleep timer settings | Player |
| 6.7 | `/playback/sleep-timer` | POST | Set sleep timer (duration or end-of-episode) | Player |
| 6.8 | `/playback/sleep-timer` | DELETE | Cancel sleep timer | Player |

**Dependencies:** Engagement Service (playback state), Content Service (episode metadata)
**Estimated Effort:** 5-8 story points

---

### Phase 7: Settings & Preferences (Week 5) 🟠 **HIGH**
*Required for: Settings screen*

| # | Endpoint | Method | Description | Frontend Screen |
|---|----------|--------|-------------|-----------------|
| 7.1 | `/settings/preferences` | GET | User preferences (theme, language, font, quality, auto-download, notifications) | Settings |
| 7.2 | `/settings/preferences` | PATCH | Update preferences | Settings |
| 7.3 | `/settings/cache-info` | GET | Cache size, breakdown by type | Settings |
| 7.4 | `/settings/clear-cache` | POST | Clear cache (optional: selective by type) | Settings |
| 7.5 | `/app/version` | GET | App version, build info, force-update flag | Settings, Splash |
| 7.6 | `/settings/export-data` | POST | Request data export (GDPR) | Settings |
| 7.7 | `/settings/delete-account` | POST | Initiate account deletion | Settings |

**Dependencies:** Identity Service, Content Service (cache), File Storage
**Estimated Effort:** 5-7 story points

---

### Phase 8: Creator Dashboard (Week 5-6) 🟡 **MEDIUM**
*Required for: Creator portal (if applicable)*

| # | Endpoint | Method | Description | Frontend Screen |
|---|----------|--------|-------------|-----------------|
| 8.1 | `/creator/dashboard` | GET | Overview stats (total plays, subscribers, revenue) | Creator |
| 8.2 | `/creator/podcasts` | GET | Creator's podcasts with stats | Creator |
| 8.3 | `/creator/podcasts/{id}/analytics` | GET | Detailed analytics per podcast (time range, geography, sources) | Creator |
| 8.4 | `/creator/episodes/{id}/analytics` | GET | Episode-level analytics (retention, completion rate) | Creator |
| 8.5 | `/creator/revenue` | GET | Revenue summary (if monetization enabled) | Creator |
| 8.6 | `/creator/payouts` | GET | Payout history | Creator |

**Dependencies:** Content Service, Engagement Service (analytics), Payment Service
**Estimated Effort:** 10-15 story points

---

## 🏗️ Technical Architecture Notes

### Service Ownership

| API Group | Primary Service | Secondary Services |
|-----------|-----------------|-------------------|
| Home/Feed | **Gateway** (aggregator) | Content, Engagement |
| Categories | **Content Service** | - |
| Library | **Engagement Service** | Content, Identity |
| Search | **Content Service** + Search Index | - |
| Profile/Social | **Identity Service** | Engagement, Content |
| Episode Interactions | **Engagement Service** | Content |
| Playback Queue | **Engagement Service** | Content |
| Settings | **Identity Service** | Content, Gateway |
| Creator | **Content Service** | Engagement |

### Data Models Needed

```csharp
// Library
public class DownloadRecord { Guid Id; Guid UserId; Guid EpisodeId; DownloadStatus Status; 
    long BytesDownloaded; long TotalBytes; DateTime ExpiresAt; }

// Playlists
public class Playlist { Guid Id; Guid UserId; string Title; string? Description; 
    bool IsPublic; List<Guid> EpisodeIds; DateTime CreatedAt; }

// Boards/Collections
public class Board { Guid Id; Guid UserId; string Title; string? CoverImageUrl; 
    List<BoardItem> Items; bool IsPublic; }

public class BoardItem { Guid EpisodeId; int Order; DateTime AddedAt; }

// Notifications
public class Notification { Guid Id; Guid UserId; NotificationType Type; 
    string Title; string Body; Guid? RelatedEntityId; bool IsRead; DateTime CreatedAt; }

// Playback Queue
public class PlaybackQueue { Guid UserId; List<QueueItem> Items; int CurrentIndex; 
    PlaybackSpeed Speed; SleepTimer? SleepTimer; }

public class QueueItem { Guid EpisodeId; Guid PodcastId; int Order; }
```

### Database Migrations Required

- `Engagement`: Downloads, Playlists, PlaylistItems, Boards, BoardItems, Notifications, EpisodeLikes, EpisodeBookmarks, EpisodeRatings, Comments, UserFollows, UserBadges
- `Content`: Search index sync, Analytics aggregations
- `Identity`: UserPreferences, UserSettings

---

## 🔗 Frontend Screen → API Mapping

| Frontend Screen | Stitch Screen ID | Required API Phases |
|-----------------|------------------|---------------------|
| Home | `4e56356ce5044d7b965a51971cb7c66f` | Phase 1 |
| Explore/Category | `86224c5ff4ab4e6b9cafb4a4cadee4b4` | Phase 1, 3 |
| Podcast Detail | `4209a4428d4849af8952495389306f4c` | Phase 1, 4, 5 |
| Episode Player | `9bb069a453e74599b8ef6c44c0d7818d` | Phase 5, 6 |
| Search Results | `729f24e9244d409fa38cfd1e67b0e598` | Phase 3 |
| Library | `a90f46e5d9874ab1856c205e5dbeea4a` | Phase 2 |
| Profile | `322ee655236240f08cee3bdd15aefeb2` | Phase 4 |
| Login | `567ed115ed3344f0ac4a78267dcff917` | ✅ Done |
| Register | `8bf868d4b86a4926865748a53397a9da` | ✅ Done |
| Settings | `e80b7eb9253a40e2a9f7e0506f82d536` | Phase 7 |
| Scan Audio Card | `86ebd074257d440286263fe32c52a77e` | ✅ Done |

---

## 📝 Implementation Checklist Template

For each endpoint, track:

- [ ] **Contract** - OpenAPI spec defined
- [ ] **DTOs** - Request/Response models created
- [ ] **Validation** - Input validation implemented
- [ ] **Handler** - Use case / command / query implemented
- [ ] **Repository** - Data access layer
- [ ] **Integration** - Wired in controller + DI
- [ ] **Tests** - Unit + integration tests passing
- [ ] **Documentation** - Swagger annotations complete
- [ ] **Deploy** - Migration run, feature flag ready

---

## 🚀 Quick Start for New Chat Session

```bash
# 1. Clone/navigate to backend
cd Shenok.Back

# 2. Check current branch
git status

# 3. Create feature branch for Phase 1
git checkout -b feat/phase1-home-feed

# 4. Run tests to ensure baseline
dotnet test

# 5. Start implementing Phase 1 endpoints
# Priority order: 1.1 → 1.2 → 1.3 → 1.4 → 1.5 → 1.6
```

---

## 📚 Reference Files

- **Design System:** `DESIGN.md` (generated via Stitch design-md skill)
- **Stitch Project:** https://stitch.withgoogle.com/projects/7899993151646112928
- **Existing Controllers:** `src/**/Controllers/*.cs`
- **Shared Kernel:** `src/Shared/Shenok.Back.SharedKernel/`
- **API Contracts:** `src/Shared/Shenok.Back.Api.Shared/`

---

## 🎯 Definition of Done per Phase

A phase is complete when:
1. All endpoints return 200/201 with correct response shapes
2. Integration tests pass against real database
3. Swagger UI shows all endpoints with examples
4. Frontend can consume without mock data
5. Performance: p95 < 200ms for reads, < 500ms for writes
6. Error handling: proper ProblemDetails (RFC 7807) for all failure modes

---

*This roadmap is a living document. Update checkboxes and notes as you progress through each phase.*