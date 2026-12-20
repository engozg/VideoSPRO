import CryptoKit
import Foundation

struct Sha256Result: Codable {
    let path: String
    let sha256: String
    let bytes: Int64
}

struct ItunesSearchItem: Codable {
    let trackId: Int?
    let trackName: String?
    let collectionName: String?
    let artistName: String?
    let primaryGenreName: String?
    let releaseDate: String?
    let artworkUrl100: String?
    let longDescription: String?
}

struct ItunesSearchResponse: Codable {
    let resultCount: Int
    let results: [ItunesSearchItem]
}

enum MetadataEngine {
    static func sha256(path: String) throws -> Sha256Result {
        let url = URL(fileURLWithPath: path)
        guard FileManager.default.fileExists(atPath: url.path) else {
            throw NSError(domain: "VideoSPRO.Crypto", code: 1, userInfo: [
                NSLocalizedDescriptionKey: "Dosya bulunamadı: \(path)"
            ])
        }
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }

        var hasher = SHA256()
        var total: Int64 = 0
        while autoreleasepool(invoking: {
            let chunk = handle.readData(ofLength: 1024 * 1024)
            if chunk.isEmpty { return false }
            hasher.update(data: chunk)
            total += Int64(chunk.count)
            return true
        }) {}

        let digest = hasher.finalize()
        let hex = digest.map { String(format: "%02x", $0) }.joined()
        return Sha256Result(path: url.path, sha256: hex, bytes: total)
    }

    static func searchITunes(query: String, entity: String, country: String) async throws -> ItunesSearchResponse {
        var components = URLComponents()
        components.scheme = "https"
        components.host = "itunes.apple.com"
        components.path = "/search"
        components.queryItems = [
            URLQueryItem(name: "term", value: query),
            URLQueryItem(name: "entity", value: entity),
            URLQueryItem(name: "country", value: country),
            URLQueryItem(name: "limit", value: "15")
        ]

        guard let url = components.url, url.scheme == "https" else {
            throw NSError(domain: "VideoSPRO.Metadata", code: 1, userInfo: [
                NSLocalizedDescriptionKey: "Yalnızca HTTPS iTunes arama URL'lerine izin verilir."
            ])
        }

        var request = URLRequest(url: url)
        request.timeoutInterval = 15
        let (data, response) = try await URLSession.shared.data(for: request)
        if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
            throw NSError(domain: "VideoSPRO.Metadata", code: http.statusCode, userInfo: [
                NSLocalizedDescriptionKey: "iTunes API HTTP \(http.statusCode) hatası döndürdü."
            ])
        }
        return try JSONDecoder().decode(ItunesSearchResponse.self, from: data)
    }
}
