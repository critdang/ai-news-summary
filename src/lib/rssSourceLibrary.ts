import { AUSTRALIAN_NEWS_CATEGORY } from "@/lib/australianNewsFeeds";

export type RssSourceLibraryEntry = {
  id: string;
  publisher: string;
  title: string;
  url: string;
  category: string;
};

export const RSS_SOURCE_LIBRARY: RssSourceLibraryEntry[] = [
  {
    id: "sbs-top-stories",
    publisher: "SBS News",
    title: "Top Stories",
    url: "https://www.sbs.com.au/news/feed",
    category: AUSTRALIAN_NEWS_CATEGORY,
  },
  {
    id: "sbs-latest-news",
    publisher: "SBS News",
    title: "Latest News",
    url: "https://www.sbs.com.au/news/topic/latest/feed",
    category: AUSTRALIAN_NEWS_CATEGORY,
  },
  {
    id: "7news-top-stories",
    publisher: "7NEWS",
    title: "Top Stories",
    url: "https://7news.com.au/feed",
    category: AUSTRALIAN_NEWS_CATEGORY,
  },
  {
    id: "7news-general-news",
    publisher: "7NEWS",
    title: "General News",
    url: "https://7news.com.au/news/rss",
    category: AUSTRALIAN_NEWS_CATEGORY,
  },
  {
    id: "7news-sport",
    publisher: "7NEWS",
    title: "Sport",
    url: "https://7news.com.au/sport/rss",
    category: AUSTRALIAN_NEWS_CATEGORY,
  },
  {
    id: "7news-lifestyle",
    publisher: "7NEWS",
    title: "Lifestyle",
    url: "https://7news.com.au/lifestyle/rss",
    category: AUSTRALIAN_NEWS_CATEGORY,
  },
  {
    id: "7news-entertainment",
    publisher: "7NEWS",
    title: "Entertainment",
    url: "https://7news.com.au/entertainment/rss",
    category: AUSTRALIAN_NEWS_CATEGORY,
  },
  {
    id: "7news-finance",
    publisher: "7NEWS",
    title: "Finance",
    url: "https://7news.com.au/business/finance/rss",
    category: AUSTRALIAN_NEWS_CATEGORY,
  },
  {
    id: "7news-politics",
    publisher: "7NEWS",
    title: "Politics",
    url: "https://7news.com.au/politics/rss",
    category: AUSTRALIAN_NEWS_CATEGORY,
  },
  {
    id: "7news-sunrise",
    publisher: "7NEWS",
    title: "Sunrise",
    url: "https://7news.com.au/sunrise/rss",
    category: AUSTRALIAN_NEWS_CATEGORY,
  },
  {
    id: "vnexpress-the-gioi",
    publisher: "VnExpress",
    title: "Thế giới",
    url: "https://vnexpress.net/rss/the-gioi.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-thoi-su",
    publisher: "VnExpress",
    title: "Thời sự",
    url: "https://vnexpress.net/rss/thoi-su.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-kinh-doanh",
    publisher: "VnExpress",
    title: "Kinh doanh",
    url: "https://vnexpress.net/rss/kinh-doanh.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-giai-tri",
    publisher: "VnExpress",
    title: "Giải trí",
    url: "https://vnexpress.net/rss/giai-tri.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-the-thao",
    publisher: "VnExpress",
    title: "Thể thao",
    url: "https://vnexpress.net/rss/the-thao.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-phap-luat",
    publisher: "VnExpress",
    title: "Pháp luật",
    url: "https://vnexpress.net/rss/phap-luat.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-giao-duc",
    publisher: "VnExpress",
    title: "Giáo dục",
    url: "https://vnexpress.net/rss/giao-duc.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-goc-nhin",
    publisher: "VnExpress",
    title: "Góc nhìn",
    url: "https://vnexpress.net/rss/goc-nhin.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-bat-dong-san",
    publisher: "VnExpress",
    title: "Bất động sản",
    url: "https://vnexpress.net/rss/bat-dong-san.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-tin-moi-nhat",
    publisher: "VnExpress",
    title: "Tin mới nhất",
    url: "https://vnexpress.net/rss/tin-moi-nhat.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-tin-noi-bat",
    publisher: "VnExpress",
    title: "Tin nổi bật",
    url: "https://vnexpress.net/rss/tin-noi-bat.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-suc-khoe",
    publisher: "VnExpress",
    title: "Sức khỏe",
    url: "https://vnexpress.net/rss/suc-khoe.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-doi-song",
    publisher: "VnExpress",
    title: "Đời sống",
    url: "https://vnexpress.net/rss/gia-dinh.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-du-lich",
    publisher: "VnExpress",
    title: "Du lịch",
    url: "https://vnexpress.net/rss/du-lich.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-khoa-hoc-cong-nghe",
    publisher: "VnExpress",
    title: "Khoa học công nghệ",
    url: "https://vnexpress.net/rss/khoa-hoc-cong-nghe.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-xe",
    publisher: "VnExpress",
    title: "Xe",
    url: "https://vnexpress.net/rss/oto-xe-may.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-y-kien",
    publisher: "VnExpress",
    title: "Ý kiến",
    url: "https://vnexpress.net/rss/y-kien.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-tam-su",
    publisher: "VnExpress",
    title: "Tâm sự",
    url: "https://vnexpress.net/rss/tam-su.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-vne-go",
    publisher: "VnExpress",
    title: "VnE-GO",
    url: "https://vnexpress.net/rss/vne-go.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-thu-gian",
    publisher: "VnExpress",
    title: "Thư giãn",
    url: "https://vnexpress.net/rss/thu-gian.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-spotlight",
    publisher: "VnExpress",
    title: "Spotlight",
    url: "https://vnexpress.net/rss/spotlight.rss",
    category: "Vietnamese News",
  },
  {
    id: "vnexpress-tin-xem-nhieu",
    publisher: "VnExpress",
    title: "Tin xem nhiều",
    url: "https://vnexpress.net/rss/tin-xem-nhieu.rss",
    category: "Vietnamese News",
  },
];

export function getRssSourceLibraryEntry(id: string): RssSourceLibraryEntry | undefined {
  return RSS_SOURCE_LIBRARY.find((entry) => entry.id === id);
}
